import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const saveMyTeamMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/bio-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/bio-api')>()),
  saveMyTeamMember,
}))

import { POST } from './route'

const session = { user: { email: 'm@example.org' } }

function req(body: unknown) {
  return new Request('http://localhost/api/my-bio/save', {
    method: 'POST',
    body: JSON.stringify(body),
  }) as unknown as import('next/server').NextRequest
}

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  saveMyTeamMember.mockReset()
  saveMyTeamMember.mockResolvedValue({ post_id: 1, queued: [], errors: [] })
})

describe('POST /api/my-bio/save', () => {
  it.each([true, false])('passes on translate: %s', async (translate) => {
    const res = await POST(req({ lang: 'de', content: 'x', translate }))

    expect(res.status).toBe(200)
    expect(saveMyTeamMember).toHaveBeenCalledWith(session, 'de', {
      content: 'x',
      translate,
    })
  })

  it('refuses a translate value that is not true or false', async () => {
    const res = await POST(req({ lang: 'de', content: 'x', translate: 'no' }))

    expect(res.status).toBe(400)
    expect(saveMyTeamMember).not.toHaveBeenCalled()
  })
})
