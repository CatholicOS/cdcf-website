import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'
import type { Session } from 'next-auth'

const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
vi.mock('@/lib/auth-utils', () => ({
  getAccessToken: (s: { accessToken?: string } | null) => s?.accessToken,
}))

import { accountOf } from '@/lib/comments-api'
import { GET, POST } from './[id]/route'
import { DELETE } from '../comments/[id]/route'
import { POST as MODERATE } from '../comments/[id]/moderation/route'
import { PUT } from '../me/public-name/route'

const wp = vi.fn()
const at = (id: string) => ({ params: Promise.resolve({ id }) })
const me = { user: {}, accessToken: 'token' } as unknown as Session
const request = (body?: unknown, account = accountOf(me)) =>
  new Request('https://x.org/api', {
    headers: { 'X-CDCF-Account': account },
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as NextRequest
const sent = () => {
  const [url, init] = wp.mock.calls[0]
  return {
    path: String(url).replace('https://cms.example.org/wp-json/cdcf/v1', ''),
    method: init.method,
    authorization: init.headers.Authorization,
    body: init.body && JSON.parse(init.body),
  }
}

beforeEach(() => {
  vi.stubEnv('WP_REST_URL', 'https://cms.example.org/wp-json')
  vi.stubGlobal('fetch', wp)
  wp.mockReset().mockImplementation(async () => Response.json({ comments: [] }))
  auth.mockReset().mockResolvedValue(me)
})

describe('reading', () => {
  it('works signed out', async () => {
    auth.mockResolvedValue(null)
    const response = await GET(request(), at('5'))
    expect(response.status).toBe(200)
    expect(sent()).toMatchObject({
      path: '/article-comments/5',
      method: 'GET',
      authorization: undefined,
    })
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('is as oneself signed in', async () => {
    await GET(request(), at('5'))
    expect(sent().authorization).toBe('Bearer token')
  })

  it('tells accounts apart without naming them', async () => {
    const account = async (session: unknown) => {
      auth.mockResolvedValue(session)
      return (await (await GET(request(), at('5'))).json()).account
    }
    const as = (email: string) => ({ user: { email }, accessToken: 'token' })
    const rita = await account(as('rita@example.org'))
    expect(rita).toMatch(/^[\w-]{16}$/)
    expect(await account(as('rita@example.org'))).toBe(rita)
    expect(await account(as('ann@example.org'))).not.toBe(rita)
    expect(await account(null)).toBe('')
  })
})

describe('the account', () => {
  const token = (claims: object) =>
    ['h', Buffer.from(JSON.stringify(claims)).toString('base64url'), 's'].join(
      '.'
    )
  const as = (sub: string, email: string, more = {}) =>
    accountOf({
      user: { email },
      accessToken: token({ sub, ...more }),
    } as unknown as Session)

  it('stays the same when its email address or its token changes', () => {
    const before = as('42', 'rita@example.org')
    expect(before).toMatch(/^[\w-]{16}$/)
    expect(as('42', 'rita@example.com', { exp: 9 })).toBe(before)
    expect(as('43', 'rita@example.org')).not.toBe(before)
  })
})

describe('writing', () => {
  it('is refused when it was written by another account', async () => {
    const others = ['', 'ann', accountOf(null)]
    for (const account of others) {
      const answers = [
        await POST(request({ text: 'x' }, account), at('5')),
        await MODERATE(request({ action: 'spam' }, account), at('5')),
        await DELETE(request(undefined, account), at('5')),
        await PUT(request({ name: 'Rita' }, account)),
      ]
      for (const response of answers) {
        expect(response.status).toBe(409)
        expect((await response.json()).error).toBe('account_changed')
      }
    }
    expect(wp).not.toHaveBeenCalled()
  })

  it('asks for a new session when this one could not be renewed', async () => {
    auth.mockResolvedValue({ user: {} })
    expect((await POST(request({ text: 'x' }), at('5'))).status).toBe(401)
  })

  it('sends the text and the comment answered', async () => {
    const text = 'Ciao <b> & 😀\n'
    const response = await POST(request({ text, reply_to: 7 }), at('5'))
    expect(response.status).toBe(200)
    expect(sent()).toMatchObject({
      path: '/article-comments/5',
      method: 'POST',
      body: { text, reply_to: 7 },
    })
  })

  it('decides, deletes and names', async () => {
    await MODERATE(request({ action: 'spam' }), at('9'))
    expect(sent()).toMatchObject({
      path: '/comments/9/moderation',
      method: 'POST',
      body: { action: 'spam' },
    })
    wp.mockClear()
    await DELETE(request(), at('9'))
    expect(sent()).toMatchObject({ path: '/comments/9', method: 'DELETE' })
    wp.mockClear()
    await PUT(request({ name: 'Rita' }))
    expect(sent()).toMatchObject({
      path: '/me/public-name',
      method: 'PUT',
      body: { name: 'Rita' },
    })
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    const statuses = [
      await POST(request({ text: 'x' }), at('5')),
      await MODERATE(request({ action: 'spam' }), at('5')),
      await DELETE(request(), at('5')),
      await PUT(request({ name: 'Rita' })),
    ].map((r) => r.status)
    expect(statuses).toEqual([401, 401, 401, 401])
    expect(wp).not.toHaveBeenCalled()
  })

  it.each([
    ['no text', () => POST(request({ text: 7 }), at('5')), 'invalid_field'],
    [
      'a long text',
      () => POST(request({ text: 'é'.repeat(5001) }), at('5')),
      'comment_too_long',
    ],
    [
      'a strange answer',
      () => POST(request({ text: 'x', reply_to: 'y' }), at('5')),
      'invalid_field',
    ],
    [
      'an unknown action',
      () => MODERATE(request({ action: 'delete' }), at('5')),
      'invalid_field',
    ],
    ['a bad id', () => DELETE(request(), at('5x')), 'invalid_id'],
    ['no name', () => PUT(request({})), 'invalid_field'],
  ])('refuses %s', async (_what, call, error) => {
    const response = await call()
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe(error)
    expect(wp).not.toHaveBeenCalled()
  })

  it("passes on WordPress's refusal", async () => {
    wp.mockResolvedValue(
      Response.json({ code: 'too_fast', message: 'Wait' }, { status: 429 })
    )
    const response = await POST(request({ text: 'x' }), at('5'))
    expect(response.status).toBe(429)
    expect((await response.json()).error).toBe('too_fast')
  })
})

describe('an answer of WordPress without a conversation', () => {
  it.each([
    ['unreadable', () => new Response('{"comm')],
    ['empty', () => Response.json({})],
  ])('is an error, not one (%s)', async (_, body) => {
    wp.mockImplementation(async () => body())
    expect((await GET(request(), at('5'))).status).toBe(502)
    expect((await POST(request({ text: 'Hi' }), at('5'))).status).toBe(502)
  })
})
