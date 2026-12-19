import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (message: string) => void

const fake = vi.hoisted(() => ({
  options: [] as unknown[],
  handlers: new Map<string, Handler>(),
  connect: vi.fn(),
  subscribe: vi.fn(),
  on: vi.fn(),
  connectPending: false,
}))

vi.mock('redis', () => ({
  createClient: (options: unknown) => {
    fake.options.push(options)
    const client = {
      on: (...args: unknown[]) => {
        fake.on(...args)
        return client
      },
      connect: () => {
        fake.connect()
        return fake.connectPending
          ? new Promise(() => {})
          : Promise.resolve(client)
      },
      subscribe: (channel: string, handler: Handler) => {
        fake.subscribe(channel)
        fake.handlers.set(channel, handler)
        return Promise.resolve()
      },
    }
    return client
  },
}))

const translation = {
  type: 'translation',
  at: 1,
  post_id: 12,
  original_id: 10,
  post_type: 'post',
  lang: 'it',
  status: 'processing',
  step: 2,
  steps: 7,
  step_at: 1,
  attempt: 1,
  error: '',
  owner_ids: [4],
}

async function load() {
  vi.resetModules()
  return import('./redis')
}

const NOT_SUBSCRIBED = 'not subscribed'

function channelHandler(): Handler {
  const handler = fake.handlers.get('cdcf:activity')
  if (!handler) throw new Error(NOT_SUBSCRIBED)
  return handler
}

/** Fire a client event as node-redis would. */
function fire(name: string, ...args: unknown[]) {
  for (const [event, handler] of fake.on.mock.calls) {
    if (event === name) (handler as (...a: unknown[]) => void)(...args)
  }
}

async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

beforeEach(() => {
  fake.options.length = 0
  fake.handlers.clear()
  fake.connect.mockReset()
  fake.subscribe.mockReset()
  fake.on.mockReset()
  fake.connectPending = false
  delete (globalThis as Record<string, unknown>).__cdcfActivitySubscriber
  vi.stubEnv('REDIS_URL', 'redis://cdcf-web:secret@127.0.0.1:6379')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('isActivityConfigured', () => {
  it('follows REDIS_URL', async () => {
    const { isActivityConfigured } = await load()
    expect(isActivityConfigured()).toBe(true)
    vi.stubEnv('REDIS_URL', '')
    expect(isActivityConfigured()).toBe(false)
  })
})

describe('subscribeActivity', () => {
  it('fans one message out to every listener until unsubscribed', async () => {
    const { subscribeActivity } = await load()
    const a = vi.fn()
    const b = vi.fn()
    const stopA = subscribeActivity(a)
    subscribeActivity(b)
    await flush()

    expect(fake.subscribe).toHaveBeenCalledWith('cdcf:activity')
    const handler = channelHandler()
    handler(JSON.stringify(translation))
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    expect(a.mock.calls[0][0]).toMatchObject({
      type: 'translation',
      postId: 12,
      originalId: 10,
      ownerIds: [4],
    })

    stopA()
    handler(JSON.stringify(translation))
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
  })

  it('connects one subscriber per process, as a subscribe-only client', async () => {
    const { subscribeActivity } = await load()
    subscribeActivity(vi.fn())
    subscribeActivity(vi.fn())
    await flush()
    expect(fake.connect).toHaveBeenCalledTimes(1)
    expect(fake.options).toEqual([
      expect.objectContaining({
        url: 'redis://cdcf-web:secret@127.0.0.1:6379',
        RESP: 2,
        disableClientInfo: true,
      }),
    ])
    expect(fake.on).toHaveBeenCalledWith('error', expect.any(Function))
  })

  it('drops invalid JSON and unknown events', async () => {
    const { subscribeActivity } = await load()
    const listener = vi.fn()
    subscribeActivity(listener)
    await flush()
    const handler = channelHandler()
    handler('not json')
    handler(JSON.stringify({ type: 'other' }))
    handler('null')
    expect(listener).not.toHaveBeenCalled()
  })

  it('keeps delivering when one listener throws', async () => {
    const { subscribeActivity } = await load()
    const after = vi.fn()
    subscribeActivity(() => {
      throw new Error('closed')
    })
    subscribeActivity(after)
    await flush()
    channelHandler()(JSON.stringify(translation))
    expect(after).toHaveBeenCalledTimes(1)
  })

  it('does not connect without REDIS_URL', async () => {
    vi.stubEnv('REDIS_URL', '')
    const { subscribeActivity } = await load()
    const stop = subscribeActivity(vi.fn())
    await flush()
    expect(fake.connect).not.toHaveBeenCalled()
    stop()
  })

  it('leaves onClose alone when the listener unsubscribes', async () => {
    const { subscribeActivity } = await load()
    const onClose = vi.fn()
    subscribeActivity(vi.fn(), onClose)()
    await flush()
    fire('error', new Error('gone'))
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('whenActivityReady', () => {
  it('is true once the channel is subscribed', async () => {
    const { whenActivityReady } = await load()
    await expect(whenActivityReady(2000)).resolves.toBe(true)
    expect(fake.subscribe).toHaveBeenCalledWith('cdcf:activity')
  })

  it('is false when Redis does not answer in time', async () => {
    vi.useFakeTimers()
    try {
      fake.connectPending = true
      const { whenActivityReady } = await load()
      const ready = whenActivityReady(2000)
      await vi.advanceTimersByTimeAsync(2000)
      await expect(ready).resolves.toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('is false without REDIS_URL', async () => {
    vi.stubEnv('REDIS_URL', '')
    const { whenActivityReady } = await load()
    await expect(whenActivityReady(2000)).resolves.toBe(false)
    expect(fake.connect).not.toHaveBeenCalled()
  })
})

describe('losing the connection', () => {
  it.each(['error', 'end'])(
    'closes every listener on %s, until Redis is ready again',
    async (event) => {
      vi.useFakeTimers()
      try {
        const { subscribeActivity, whenActivityReady } = await load()
        const listener = vi.fn()
        const onClose = vi.fn()
        subscribeActivity(listener, onClose)
        await expect(whenActivityReady(2000)).resolves.toBe(true)

        fire(event, new Error('gone'))
        expect(onClose).toHaveBeenCalledTimes(1)
        channelHandler()(JSON.stringify(translation))
        expect(listener).not.toHaveBeenCalled()

        const ready = whenActivityReady(2000)
        await vi.advanceTimersByTimeAsync(2000)
        await expect(ready).resolves.toBe(false)

        fire('ready')
        await expect(whenActivityReady(2000)).resolves.toBe(true)
        fire('error', new Error('again'))
        expect(onClose).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    }
  )
})
