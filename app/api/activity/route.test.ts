import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const fetchActivity = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ fetchActivity }))

import { GET } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  fetchActivity.mockReset()
})

describe('GET /api/activity', () => {
  it('returns the snapshot', async () => {
    const snapshot = { role: 'admin', userId: 1, items: [], jobs: [] }
    fetchActivity.mockResolvedValue(snapshot)
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual(snapshot)
    expect(fetchActivity).toHaveBeenCalledWith(session)
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
  })

  it('maps WordPress errors', async () => {
    fetchActivity.mockRejectedValue(
      new ReviewApiError('down', 502, 'wp_unreachable')
    )
    const res = await GET()
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({
      error: 'wp_unreachable',
      message: 'down',
    })
  })
})
