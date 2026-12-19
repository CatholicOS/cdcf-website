import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const fetchNotifications = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ fetchNotifications }))

import { GET } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const get = (qs = '') =>
  GET(new NextRequest(`http://localhost/api/notifications${qs}`))
const page = { items: [], unread: 0, hasMore: false }

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  fetchNotifications.mockReset()
  fetchNotifications.mockResolvedValue(page)
})

describe('GET /api/notifications', () => {
  it('passes the filter and page through', async () => {
    const res = await get('?unread=1&page=3')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(page)
    expect(fetchNotifications).toHaveBeenCalledWith(session, {
      unread: true,
      page: 3,
    })
  })

  it('treats a junk page as page 1', async () => {
    await get('?page=abc')
    expect(fetchNotifications).toHaveBeenCalledWith(session, {
      unread: false,
      page: 1,
    })
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await get()).status).toBe(401)
  })

  it('maps WordPress errors', async () => {
    fetchNotifications.mockRejectedValue(
      new ReviewApiError('no', 403, 'rest_forbidden')
    )
    expect((await get()).status).toBe(403)
  })
})
