import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const markNotificationsRead = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ markNotificationsRead }))

import { POST } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const post = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  markNotificationsRead.mockReset()
  markNotificationsRead.mockResolvedValue({ unread: 0 })
})

describe('POST /api/notifications/read', () => {
  it('marks all', async () => {
    const res = await post({ all: true })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ unread: 0 })
    expect(markNotificationsRead).toHaveBeenCalledWith(session, { all: true })
  })

  it('marks ids', async () => {
    await post({ ids: [4, 5] })
    expect(markNotificationsRead).toHaveBeenCalledWith(session, { ids: [4, 5] })
  })

  it.each([
    [{}],
    [{ ids: [] }],
    [{ ids: [1, 'x'] }],
    [{ ids: [0] }],
    [{ ids: [1.5] }],
    [{ ids: Array.from({ length: 201 }, (_, i) => i + 1) }],
  ])('rejects %j', async (body) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_field', field: 'ids' })
    expect(markNotificationsRead).not.toHaveBeenCalled()
  })

  it('names the all field when it is not true', async () => {
    const res = await post({ all: 'yes' })
    expect(await res.json()).toEqual({ error: 'invalid_field', field: 'all' })
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await post({ all: true })).status).toBe(401)
  })

  it('maps WordPress errors', async () => {
    markNotificationsRead.mockRejectedValue(
      new ReviewApiError('no', 403, 'rest_forbidden')
    )
    expect((await post({ all: true })).status).toBe(403)
  })
})
