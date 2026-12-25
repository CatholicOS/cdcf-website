import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const removeInboxItems = vi.hoisted(() => vi.fn())
vi.mock('@/lib/review-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/review-api')>()),
  removeInboxItems,
}))

import { POST } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const post = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/review/inbox/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  removeInboxItems.mockReset()
  removeInboxItems.mockResolvedValue({ unread: 2 })
})

describe('POST /api/review/inbox/remove', () => {
  it('removes the ids', async () => {
    const res = await post({ event_ids: [4, 5] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ unread: 2 })
    expect(removeInboxItems).toHaveBeenCalledWith(session, [4, 5])
  })

  it.each([
    [undefined],
    [[]],
    [[1, 'x']],
    [[0]],
    [[1.5]],
    [Array.from({ length: 201 }, (_, i) => i + 1)],
  ])('rejects %j', async (ids) => {
    expect((await post({ event_ids: ids })).status).toBe(400)
    expect(removeInboxItems).not.toHaveBeenCalled()
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await post({ event_ids: [4] })).status).toBe(401)
  })

  it('passes on what WordPress answers', async () => {
    removeInboxItems.mockRejectedValue(
      new ReviewApiError('x', 500, 'remove_failed')
    )
    expect((await post({ event_ids: [4] })).status).toBe(500)
  })
})
