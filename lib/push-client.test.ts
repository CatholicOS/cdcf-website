// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  disablePush,
  enablePush,
  pushState,
  pushResumable,
  refreshPushSubscription,
  removeThisDevice,
  urlBase64ToUint8Array,
} from './push-client'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const sub = (endpoint = 'https://push.example/1') => ({
  endpoint,
  toJSON: () => ({ endpoint, keys: { p256dh: 'P', auth: 'A' } }),
  unsubscribe: vi.fn(() => {
    subscription = null
    return Promise.resolve(true)
  }),
})

let fetchMock: ReturnType<typeof vi.fn>
let subscription: ReturnType<typeof sub> | null
let registration: {
  active: unknown
  pushManager: {
    getSubscription: ReturnType<typeof vi.fn>
    subscribe: ReturnType<typeof vi.fn>
  }
}
let permission: string
let requestPermission: ReturnType<typeof vi.fn>
let register: ReturnType<typeof vi.fn>

function install() {
  subscription = null
  registration = {
    active: {},
    pushManager: {
      getSubscription: vi.fn(() => Promise.resolve(subscription)),
      subscribe: vi.fn(() => {
        subscription = sub()
        return Promise.resolve(subscription)
      }),
    },
  }
  register = vi.fn(() => Promise.resolve(registration))
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register,
      getRegistration: vi.fn(() => Promise.resolve(registration)),
      ready: Promise.resolve(registration),
    },
  })
  vi.stubGlobal('PushManager', class {})
  requestPermission = vi.fn(() => Promise.resolve(permission))
  vi.stubGlobal('Notification', {
    get permission() {
      return permission
    },
    requestPermission,
  })
}

beforeEach(() => {
  permission = 'default'
  localStorage.clear()
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/push/key') return json({ key: 'BAAA' })
    if (init?.method === 'POST') return json({ saved: true }, 201)
    if (init?.method === 'DELETE') return json({ deleted: true })
    return json({}, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  install()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

const posts = () =>
  fetchMock.mock.calls.filter(
    ([u, i]) => u === '/api/push/subscriptions' && i?.method === 'POST'
  )

describe('urlBase64ToUint8Array', () => {
  it('decodes url-safe base64', () => {
    expect([...urlBase64ToUint8Array('-_8')]).toEqual([251, 255])
  })
})

describe('pushState', () => {
  it('is unsupported without PushManager', async () => {
    vi.stubGlobal('PushManager', undefined)
    expect(await pushState()).toBe('unsupported')
  })

  it('is disabled when the server key is empty', async () => {
    fetchMock.mockImplementation(async () => json({ key: '' }))
    expect(await pushState()).toBe('disabled')
  })

  it('is denied when permission is denied', async () => {
    permission = 'denied'
    expect(await pushState()).toBe('denied')
  })

  it('is off without a subscription and on with one', async () => {
    expect(await pushState()).toBe('off')
    subscription = sub()
    expect(await pushState()).toBe('on')
  })
})

describe('enablePush', () => {
  it('registers, subscribes, posts and returns on', async () => {
    permission = 'default'
    requestPermission.mockImplementation(() => {
      permission = 'granted'
      return Promise.resolve('granted')
    })
    expect(await enablePush('it')).toBe('on')
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
    expect(registration.pushManager.subscribe.mock.calls[0][0]).toMatchObject({
      userVisibleOnly: true,
    })
    const [, init] = posts()[0]
    expect(JSON.parse(init.body)).toEqual({
      endpoint: 'https://push.example/1',
      keys: { p256dh: 'P', auth: 'A' },
      lang: 'it',
    })
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeTruthy()
  })

  it('returns denied without posting when permission is refused', async () => {
    requestPermission.mockResolvedValue('denied')
    permission = 'denied'
    expect(await enablePush('en')).toBe('denied')
    expect(posts()).toHaveLength(0)
  })

  it('does not stay on when the server refuses the subscription', async () => {
    permission = 'granted'
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/api/push/key'
        ? json({ key: 'BAAA' })
        : init?.method === 'POST'
          ? json({ code: 'push_disabled' }, 503)
          : json({ deleted: true })
    )
    expect(await enablePush('en')).toBe('off')
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })
})

describe('enablePush cleanup', () => {
  it('is cancelled by removeThisDevice before it saves', async () => {
    permission = 'granted'
    let release: (s: ReturnType<typeof sub>) => void = () => {}
    registration.pushManager.subscribe.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve
        })
    )
    const pending = enablePush('en')
    await new Promise((r) => setTimeout(r, 0))
    await removeThisDevice()
    const created = sub()
    subscription = created
    release(created)
    expect(await pending).toBe('off')
    expect(posts()).toHaveLength(0)
    expect(created.unsubscribe).toHaveBeenCalled()
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })

  it('unsubscribes a new subscription when the save rejects', async () => {
    permission = 'granted'
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      throw new Error('offline')
    })
    expect(await enablePush('en')).toBe('off')
    expect(subscription).toBeNull()
  })

  it('unsubscribes a new subscription when the save is refused', async () => {
    permission = 'granted'
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/push/key' ? json({ key: 'BAAA' }) : json({}, 503)
    )
    expect(await enablePush('en')).toBe('off')
    expect(subscription).toBeNull()
  })

  it('keeps a pre-existing subscription when the save fails', async () => {
    permission = 'granted'
    const existing = sub()
    subscription = existing
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      throw new Error('offline')
    })
    expect(await enablePush('en')).toBe('off')
    expect(existing.unsubscribe).not.toHaveBeenCalled()
    expect(subscription).toBe(existing)
  })
})

describe('enablePush across tabs', () => {
  it("a failed enable does not undo another tab's saved subscription", async () => {
    permission = 'granted'
    // The browser's lock manager, shared by every tab of the origin.
    let queue: Promise<unknown> = Promise.resolve()
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (_name: string, fn: () => Promise<unknown>) => {
          const run = queue.then(fn, fn)
          queue = run.catch(() => undefined)
          return run
        },
      },
    })
    let post = 0
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method !== 'POST') return json({})
      post += 1
      if (post === 1) {
        // Tab A's save is slow and then fails.
        await new Promise((r) => setTimeout(r, 20))
        throw new Error('offline')
      }
      return json({ saved: true }, 201)
    })
    const tabA = enablePush('en')
    const tabB = enablePush('en')
    expect(await tabA).toBe('off')
    expect(await tabB).toBe('on')
    expect(subscription).not.toBeNull()
    Reflect.deleteProperty(navigator, 'locks')
  })
})

describe('enablePush ordering', () => {
  it('asks for permission before any network call', async () => {
    const order: string[] = []
    requestPermission.mockImplementation(() => {
      order.push('permission')
      permission = 'granted'
      return Promise.resolve('granted')
    })
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      order.push(`fetch ${init?.method ?? 'GET'} ${url}`)
      return url === '/api/push/key' ? json({ key: 'BAAA' }) : json({}, 201)
    })
    await enablePush('en')
    expect(order[0]).toBe('permission')
    expect(order[1]).toBe('fetch GET /api/push/key')
  })

  it('returns to the current state when the worker never activates', async () => {
    vi.useFakeTimers()
    permission = 'granted'
    registration.pushManager.subscribe.mockImplementation(
      () => new Promise(() => {})
    )
    ;(registration as Record<string, unknown>).active = null
    const result = enablePush('en')
    await vi.advanceTimersByTimeAsync(11_000)
    expect(await result).toBe('off')
  })
})

describe('refreshPushSubscription', () => {
  it('re-posts only after 24 hours', async () => {
    vi.useFakeTimers()
    permission = 'granted'
    subscription = sub()
    localStorage.setItem('cdcf_push_saved_at', String(Date.now()))
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(0)
    vi.setSystemTime(Date.now() + 25 * 3600 * 1000)
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(1)
  })

  it('re-posts at once when another member is signed in', async () => {
    permission = 'granted'
    subscription = sub()
    await enablePush('en', 'a@example.org')
    expect(posts()).toHaveLength(1)
    expect(localStorage.getItem('cdcf_push_saved_for')).not.toContain('a@')
    await refreshPushSubscription('en', 'a@example.org')
    expect(posts()).toHaveLength(1)
    await refreshPushSubscription('en', 'b@example.org')
    expect(posts()).toHaveLength(2)
    await refreshPushSubscription('en', 'b@example.org')
    expect(posts()).toHaveLength(2)
  })

  it('does not post when the server has no key', async () => {
    permission = 'granted'
    subscription = sub()
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/push/key' ? json({ key: '' }) : json({})
    )
    await refreshPushSubscription('en', 'a@example.org')
    expect(posts()).toHaveLength(0)
  })

  it('still re-saves when local storage throws', async () => {
    permission = 'granted'
    subscription = sub()
    const broken = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    vi.stubGlobal('localStorage', {
      getItem: broken,
      setItem: broken,
      removeItem: broken,
    })
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(1)
  })

  it('does nothing when off', async () => {
    permission = 'granted'
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(0)
  })
})

describe('after signing out and in again', () => {
  it('subscribes again for the member who turned it on', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice()
    expect(subscription).toBeNull()
    await refreshPushSubscription('it', 'a@example.org')
    expect(subscription).not.toBeNull()
    expect(posts()).toHaveLength(2)
    expect(JSON.parse(posts()[1][1].body).lang).toBe('it')
  })

  it('does not subscribe for another member', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice()
    await refreshPushSubscription('en', 'b@example.org')
    expect(subscription).toBeNull()
    expect(posts()).toHaveLength(1)
  })

  it('does not subscribe after the switch was turned off', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await disablePush()
    await refreshPushSubscription('en', 'a@example.org')
    expect(subscription).toBeNull()
    expect(posts()).toHaveLength(1)
  })

  it('stays off when the browser refuses without a tap', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice()
    registration.pushManager.subscribe.mockRejectedValueOnce(
      new DOMException('gesture', 'NotAllowedError')
    )
    await refreshPushSubscription('en', 'a@example.org')
    expect(subscription).toBeNull()
    expect(await pushResumable('a@example.org')).toBe(true)
  })

  it('is resumable only for the member who turned it on', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    expect(await pushResumable('a@example.org')).toBe(false)
    await removeThisDevice()
    expect(await pushResumable('a@example.org')).toBe(true)
    expect(await pushResumable('b@example.org')).toBe(false)
    expect(await pushResumable()).toBe(false)
    await refreshPushSubscription('en', 'b@example.org')
    await disablePush()
    expect(await pushResumable('a@example.org')).toBe(false)
  })
})

describe('disablePush and removeThisDevice', () => {
  it('unsubscribes and deletes on the server', async () => {
    permission = 'granted'
    subscription = sub()
    const s = subscription
    expect(await disablePush()).toBe('off')
    const del = fetchMock.mock.calls.find(([, i]) => i?.method === 'DELETE')
    expect(del).toBeDefined()
    expect(JSON.parse(del?.[1].body)).toEqual({
      endpoint: 'https://push.example/1',
    })
    expect(s.unsubscribe).toHaveBeenCalled()
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })

  it('unsubscribes locally before the DELETE resolves', async () => {
    subscription = sub()
    const s = subscription
    fetchMock.mockImplementation(() => new Promise(() => {}))
    void removeThisDevice()
    await new Promise((r) => setTimeout(r, 0))
    expect(s.unsubscribe).toHaveBeenCalled()
  })

  it('swallows a network error', async () => {
    subscription = sub()
    fetchMock.mockRejectedValue(new Error('offline'))
    await expect(removeThisDevice()).resolves.toBeUndefined()
  })

  it('resolves when unsupported', async () => {
    vi.stubGlobal('PushManager', undefined)
    await expect(removeThisDevice()).resolves.toBeUndefined()
  })
})
