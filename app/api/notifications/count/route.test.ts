import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const fetchNotificationCount = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ fetchNotificationCount }))

import { GET } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  fetchNotificationCount.mockReset()
})

describe('GET /api/notifications/count', () => {
  it('returns the unread count', async () => {
    fetchNotificationCount.mockResolvedValue({ unread: 3 })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ unread: 3 })
    expect(fetchNotificationCount).toHaveBeenCalledWith(session)
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
  })

  it('maps WordPress errors', async () => {
    fetchNotificationCount.mockRejectedValue(
      new ReviewApiError('no', 403, 'rest_forbidden')
    )
    expect((await GET()).status).toBe(403)
  })
})
