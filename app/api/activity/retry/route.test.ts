import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const retryTranslation = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({ retryTranslation }))

import { POST } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const post = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/activity/retry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  )

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  retryTranslation.mockReset()
  retryTranslation.mockResolvedValue({ postId: 12, queued: 'it' })
})

describe('POST /api/activity/retry', () => {
  it('queues the language again', async () => {
    const res = await post({ post_id: 12, original_id: 10 })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ postId: 12, queued: 'it' })
    expect(retryTranslation).toHaveBeenCalledWith(session, 12, 10)
  })

  it.each([[{}], [{ post_id: 0 }], [{ post_id: '12' }], [{ post_id: 1.5 }]])(
    'rejects %j',
    async (body) => {
      const res = await post(body)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({
        error: 'invalid_field',
        field: 'post_id',
      })
      expect(retryTranslation).not.toHaveBeenCalled()
    }
  )

  it.each([
    [{ post_id: 12 }],
    [{ post_id: 12, original_id: 0 }],
    [{ post_id: 12, original_id: '10' }],
  ])('rejects %j without the original it was shown under', async (body) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'invalid_field',
      field: 'original_id',
    })
    expect(retryTranslation).not.toHaveBeenCalled()
  })

  it('rejects a body that is not JSON', async () => {
    expect((await post('nope')).status).toBe(400)
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await post({ post_id: 12, original_id: 10 })).status).toBe(401)
  })

  it('maps WordPress errors', async () => {
    retryTranslation.mockRejectedValue(
      new ReviewApiError('no', 403, 'rest_forbidden')
    )
    expect((await post({ post_id: 12, original_id: 10 })).status).toBe(403)
  })
})
