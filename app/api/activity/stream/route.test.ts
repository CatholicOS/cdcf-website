import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActivityEvent, ActivitySnapshot } from '@/lib/activity'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const fetchActivity = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ fetchActivity }))
const redis = vi.hoisted(() => ({
  configured: true,
  listeners: new Set<(e: ActivityEvent) => void>(),
}))
vi.mock('@/lib/redis', () => ({
  isActivityConfigured: () => redis.configured,
  subscribeActivity: (listener: (e: ActivityEvent) => void) => {
    redis.listeners.add(listener)
    return () => redis.listeners.delete(listener)
  },
}))

import { GET, dynamic, runtime } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const snapshot: ActivitySnapshot = {
  role: 'owner',
  userId: 4,
  items: [],
  jobs: [],
}

function translation(ownerIds: number[]): ActivityEvent {
  return {
    type: 'translation',
    at: 1,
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
  for (const l of [...redis.listeners]) l(event)
}

let controller: AbortController
const get = () =>
  GET(
    new Request('http://localhost/api/activity/stream', {
      signal: controller.signal,
    })
  )

function bodyOf(res: Response): ReadableStream<Uint8Array> {
  if (!res.body) throw new Error('no body')
  return res.body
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

  it('answers 204 to a caller who may see nothing', async () => {
    fetchActivity.mockResolvedValue({ ...snapshot, role: 'none' })
    const res = await get()
    expect(res.status).toBe(204)
    expect(redis.listeners.size).toBe(0)
  })

  it('maps a WordPress error on the snapshot', async () => {
    fetchActivity.mockRejectedValue(
      new ReviewApiError('no', 403, 'rest_forbidden')
    )
    const res = await get()
    expect(res.status).toBe(403)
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
    expect(fetchActivity).toHaveBeenCalledWith(session)
    const [first] = await readFrames(res, 1)
    expect(first).toBe(
      `id: 1\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}`
    )

    emit(translation([9]))
    emit(translation([4]))
    const [second] = await readFrames(res, 1)
    expect(second).toBe(`id: 2\ndata: ${JSON.stringify(translation([4]))}`)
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
