import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const savePushSubscription = vi.hoisted(() => vi.fn())
const deletePushSubscription = vi.hoisted(() => vi.fn())
vi.mock('@/lib/review-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/review-api')>()),
  savePushSubscription,
  deletePushSubscription,
}))

import { DELETE, POST } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'm@example.org' } }
const sub = {
  endpoint: 'https://push.example/1',
  keys: { p256dh: 'P', auth: 'A' },
  lang: 'it',
}

function req(method: string, body: unknown) {
  return new Request('http://localhost/api/push/subscriptions', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }) as unknown as import('next/server').NextRequest
}

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  savePushSubscription.mockReset()
  deletePushSubscription.mockReset()
})

describe('POST /api/push/subscriptions', () => {
  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await POST(req('POST', sub))).status).toBe(401)
    expect(savePushSubscription).not.toHaveBeenCalled()
  })

  it('forwards the subscription', async () => {
    savePushSubscription.mockResolvedValue({ saved: true })
    const res = await POST(req('POST', sub))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ saved: true })
    expect(savePushSubscription).toHaveBeenCalledWith(session, sub)
  })

  it('rejects malformed bodies', async () => {
    expect((await POST(req('POST', 'nope'))).status).toBe(400)
    expect((await POST(req('POST', { ...sub, keys: {} }))).status).toBe(400)
    expect((await POST(req('POST', { ...sub, endpoint: '' }))).status).toBe(400)
    expect(savePushSubscription).not.toHaveBeenCalled()
  })

  it('passes a WordPress 400 through', async () => {
    savePushSubscription.mockRejectedValue(
      new ReviewApiError('bad', 400, 'invalid_endpoint')
    )
    const res = await POST(req('POST', sub))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_endpoint')
  })
})

describe('DELETE /api/push/subscriptions', () => {
  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect(
      (await DELETE(req('DELETE', { endpoint: 'https://p/1' }))).status
    ).toBe(401)
  })

  it('forwards the endpoint', async () => {
    deletePushSubscription.mockResolvedValue({ deleted: true })
    const res = await DELETE(req('DELETE', { endpoint: 'https://p/1' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ deleted: true })
    expect(deletePushSubscription).toHaveBeenCalledWith(session, 'https://p/1')
  })

  it('rejects a missing endpoint', async () => {
    expect((await DELETE(req('DELETE', {}))).status).toBe(400)
  })
})
