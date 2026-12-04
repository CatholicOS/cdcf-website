import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const fetchPushKey = vi.hoisted(() => vi.fn())
vi.mock('@/lib/review-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/review-api')>()),
  fetchPushKey,
}))

import { GET } from './route'
import { ReviewApiError } from '@/lib/review-api'

beforeEach(() => {
  fetchPushKey.mockReset()
})

describe('GET /api/push/key', () => {
  it('returns the key without a session, cacheable', async () => {
    fetchPushKey.mockResolvedValue({ key: 'K' })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ key: 'K' })
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600')
  })

  it('maps WordPress errors', async () => {
    fetchPushKey.mockRejectedValue(new ReviewApiError('x', 502, 'bad'))
    expect((await GET()).status).toBe(502)
  })
})
