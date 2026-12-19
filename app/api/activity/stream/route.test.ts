import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActivityEvent, ActivitySnapshot } from '@/lib/activity'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const fetchActivity = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ fetchActivity }))
const redis = vi.hoisted(() => ({
  configured: true,
  ready: true,
  listeners: new Map<(e: ActivityEvent) => void, () => void>(),
  waitedMs: 0,
  subscribed: 0,
}))
vi.mock('@/lib/redis', () => ({
  isActivityConfigured: () => redis.configured,
  whenActivityReady: (timeoutMs: number) => {
    redis.waitedMs = timeoutMs
    return Promise.resolve(redis.ready)
  },
  subscribeActivity: (
    listener: (e: ActivityEvent) => void,
    onClose: () => void
  ) => {
    redis.subscribed++
    redis.listeners.set(listener, onClose)
    return () => redis.listeners.delete(listener)
  },
}))

import { GET, dynamic, runtime } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const snapshot: ActivitySnapshot = {
  role: 'owner',
  userId: 4,
  generatedAt: 0,
  items: [],
  jobs: [],
}

function translation(ownerIds: number[], at = 1): ActivityEvent {
  return {
    type: 'translation',
    at,
    postId: 12,
    originalId: 10,
    postType: 'post',
    lang: 'it',
    status: 'processing',
    step: 2,
    steps: 7,
    stepAt: 1,
    attempt: 1,
    error: '',
    ownerIds,
  }
}

function emit(event: ActivityEvent) {
  for (const l of [...redis.listeners.keys()]) l(event)
}

/** What the subscriber does when it loses Redis: close every listener. */
function disconnect() {
  const closes = [...redis.listeners.values()]
  redis.listeners.clear()
  for (const close of closes) close()
}

let controller: AbortController
const get = () =>
  GET(
    new Request('http://localhost/api/activity/stream', {
      signal: controller.signal,
    })
  )

function bodyOf(res: Response): ReadableStream<Uint8Array> {
  expect(res.body).toBeTruthy()
  return res.body as ReadableStream<Uint8Array>
}

async function readFrames(res: Response, count: number): Promise<string[]> {
  const reader = bodyOf(res).getReader()
  const decoder = new TextDecoder()
  let text = ''
  while (text.split('\n\n').length - 1 < count) {
    const { value, done } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
  }
  reader.releaseLock()
  return text.split('\n\n').filter(Boolean)
}

beforeEach(() => {
  controller = new AbortController()
  auth.mockReset()
  auth.mockResolvedValue(session)
  fetchActivity.mockReset()
  fetchActivity.mockResolvedValue(snapshot)
  redis.configured = true
  redis.ready = true
  redis.subscribed = 0
  redis.listeners.clear()
})

afterEach(() => {
  controller.abort()
  vi.useRealTimers()
})

describe('GET /api/activity/stream', () => {
  it('is dynamic and runs on Node', () => {
    expect(dynamic).toBe('force-dynamic')
    expect(runtime).toBe('nodejs')
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    expect(fetchActivity).not.toHaveBeenCalled()
  })

  it('answers 503 without REDIS_URL', async () => {
    redis.configured = false
    const res = await get()
    expect(res.status).toBe(503)
    expect(redis.listeners.size).toBe(0)
  })

  it('answers 503 when Redis is configured but not ready', async () => {
    redis.ready = false
    const res = await get()
    expect(res.status).toBe(503)
    expect(redis.waitedMs).toBe(2000)
    expect(fetchActivity).not.toHaveBeenCalled()
    expect(redis.listeners.size).toBe(0)
  })

  it('answers 503 when Redis is lost while the snapshot is fetched', async () => {
    fetchActivity.mockImplementation(async () => {
      disconnect()
      return snapshot
    })
    const res = await get()
    expect(res.status).toBe(503)
    expect(redis.listeners.size).toBe(0)
  })

  it('an event emitted while the snapshot is pending is written after the snapshot frame', async () => {
    fetchActivity.mockImplementation(async () => {
      emit(translation([9]))
      emit(translation([4]))
      return snapshot
    })
    const res = await get()
    const frames = await readFrames(res, 2)
    expect(frames).toEqual([
      `id: 1\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}`,
      `id: 2\ndata: ${JSON.stringify(translation([4]))}`,
    ])
    emit(translation([4]))
    const [third] = await readFrames(res, 1)
    expect(third).toBe(`id: 3\ndata: ${JSON.stringify(translation([4]))}`)
  })

  it('drops buffered events older than the snapshot, keeps newer and live ones', async () => {
    // The snapshot already shows German as completed; a step published
    // before it was read must not turn it back into processing.
    const done: ActivitySnapshot = {
      ...snapshot,
      generatedAt: 100.5,
      items: [
        {
          originalId: 10,
          postType: 'post',
          title: 'T',
          link: '/t',
          roundStartedAt: 90,
          languages: [
            {
              lang: 'it',
              postId: 12,
              status: 'completed',
              step: 7,
              steps: 7,
              stepAt: 100,
              attempt: 1,
              error: '',
            },
          ],
        },
      ],
    }
    fetchActivity.mockImplementation(async () => {
      emit(translation([4], 100.25))
      emit(translation([4], 100.75))
      return done
    })
    const res = await get()
    const frames = await readFrames(res, 2)
    expect(frames).toEqual([
      `id: 1\nevent: snapshot\ndata: ${JSON.stringify(done)}`,
      `id: 2\ndata: ${JSON.stringify(translation([4], 100.75))}`,
    ])
    // After the flush every event is live and written, whatever its time.
    emit(translation([4], 50))
    const [third] = await readFrames(res, 1)
    expect(third).toBe(`id: 3\ndata: ${JSON.stringify(translation([4], 50))}`)
  })

  it('answers 503 when more events arrive than it can buffer during the snapshot', async () => {
    // A completion evicted from the buffer would leave the browser showing
    // the language as running; its fallback fetches a fresh snapshot.
    fetchActivity.mockImplementation(async () => {
      for (let i = 0; i < 1_001; i++) emit(translation([4], 200 + i))
      return snapshot
    })
    const res = await get()
    expect(res.status).toBe(503)
    expect(redis.listeners.size).toBe(0)
  })

  it('stops listening when the browser leaves while the snapshot is fetched', async () => {
    let finish!: (s: ActivitySnapshot) => void
    fetchActivity.mockImplementation(
      () => new Promise<ActivitySnapshot>((resolve) => (finish = resolve))
    )
    const pending = get()
    await vi.waitFor(() => expect(fetchActivity).toHaveBeenCalled())
    expect(redis.listeners.size).toBe(1)
    controller.abort()
    // Released at once, not when WordPress answers.
    expect(redis.listeners.size).toBe(0)
    finish(snapshot)
    const res = await pending
    expect(res.body).toBeNull()
    expect(redis.listeners.size).toBe(0)
  })

  it('passes on a notice published before the snapshot was read', async () => {
    // Notices are not part of the snapshot: the bell refreshes on them.
    const notice: ActivityEvent = {
      type: 'notice',
      at: 100.25,
      kind: 'translation_failed',
      postId: 10,
      postType: 'post',
      lang: 'it',
      recipientIds: [4],
    }
    fetchActivity.mockImplementation(async () => {
      emit(notice)
      return { ...snapshot, generatedAt: 100.5 }
    })
    const res = await get()
    const frames = await readFrames(res, 2)
    expect(frames[1]).toBe(`id: 2\ndata: ${JSON.stringify(notice)}`)
  })

  it('drops a reader that falls too far behind, and its backlog', async () => {
    const res = await get()
    // Nothing is read: the browser or a proxy has stalled.
    // With the snapshot unread, 999 events make 1,000 unread frames.
    for (let i = 0; i < 999; i++) emit(translation([4], 200 + i))
    expect(redis.listeners.size).toBe(1)
    emit(translation([4], 2_000))
    expect(redis.listeners.size).toBe(0)
    await expect(bodyOf(res).getReader().read()).rejects.toThrow(
      'reader_too_slow'
    )
  })

  it('closes open streams when the subscriber disconnects', async () => {
    const res = await get()
    await readFrames(res, 1)
    disconnect()
    const { done } = await bodyOf(res).getReader().read()
    expect(done).toBe(true)
  })

  it('answers 204 to a caller who may see nothing', async () => {
    fetchActivity.mockResolvedValue({ ...snapshot, role: 'none' })
    const res = await get()
    expect(res.status).toBe(204)
    expect(redis.subscribed).toBe(1)
    expect(redis.listeners.size).toBe(0)
  })

  it('maps a WordPress error on the snapshot', async () => {
    fetchActivity.mockRejectedValue(
      new ReviewApiError('no', 403, 'rest_forbidden')
    )
    const res = await get()
    expect(res.status).toBe(403)
    expect(redis.subscribed).toBe(1)
    expect(redis.listeners.size).toBe(0)
  })

  it('sends Server-Sent Events headers, and no Connection header', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/event-stream')
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform')
    expect(res.headers.get('x-accel-buffering')).toBe('no')
    expect(res.headers.has('connection')).toBe(false)
  })

  it('starts with the snapshot, then writes only events the caller may see', async () => {
    const res = await get()
    expect(fetchActivity).toHaveBeenCalledWith(session, expect.any(AbortSignal))
    const [first] = await readFrames(res, 1)
    expect(first).toBe(
      `id: 1\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}`
    )

    emit(translation([9]))
    emit(translation([4]))
    const [second] = await readFrames(res, 1)
    expect(second).toBe(`id: 2\ndata: ${JSON.stringify(translation([4]))}`)
  })

  it('leaves the error text out of a translation event for a non-administrator', async () => {
    const res = await get()
    await readFrames(res, 1)
    const failed = {
      ...translation([4]),
      status: 'failed',
      error: 'model said: …',
    } as ActivityEvent
    emit(failed)
    const [frame] = await readFrames(res, 1)
    expect(frame).toBe(
      `id: 2\ndata: ${JSON.stringify({ ...failed, error: '' })}`
    )
  })

  it('pings every 25 seconds', async () => {
    vi.useFakeTimers()
    const res = await get()
    await readFrames(res, 1)
    vi.advanceTimersByTime(25_000)
    const [ping] = await readFrames(res, 1)
    expect(ping).toBe(': ping')
  })

  it('removes its listener and stops writing when the browser leaves', async () => {
    vi.useFakeTimers()
    const res = await get()
    await readFrames(res, 1)
    expect(redis.listeners.size).toBe(1)

    controller.abort()
    expect(redis.listeners.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)

    const reader = bodyOf(res).getReader()
    const { done } = await reader.read()
    expect(done).toBe(true)
  })

  it('removes its listener when the stream is cancelled', async () => {
    const res = await get()
    await bodyOf(res).cancel()
    expect(redis.listeners.size).toBe(0)
  })
})
