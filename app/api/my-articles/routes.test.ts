import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const api = vi.hoisted(() => ({
  createMyArticle: vi.fn(),
  deleteMyArticle: vi.fn(),
  fetchMyArticles: vi.fn(),
  fetchMyArticle: vi.fn(),
  saveMyArticle: vi.fn(),
  uploadArticleImage: vi.fn(),
}))
vi.mock('@/lib/my-articles-api', () => api)
const enable = vi.hoisted(() => vi.fn())
const setCookie = vi.hoisted(() => vi.fn())
vi.mock('next/headers', () => ({
  draftMode: async () => ({ enable }),
  cookies: async () => ({ set: setCookie }),
}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`)
  },
}))

import { POST as create } from './route'
import { GET as check } from './check/route'
import { DELETE as remove, PATCH as save } from './[id]/route'
import { POST as upload } from './[id]/images/route'
import { GET as preview } from './[id]/preview/route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const URL_ = 'http://localhost/api/my-articles'
const at = (id: string) => ({ params: Promise.resolve({ id }) })
const json = (method: string, body: unknown) =>
  new NextRequest(URL_, {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
const article = {
  version: 'v',
  title: 'T',
  content: '',
  excerpt: '',
  cover_id: 0,
}
const image = (type = 'image/png', size = 3) => {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(size)], 'a.png', { type }))
  form.append('alt', 'A dove')
  return new NextRequest(URL_, { method: 'POST', body: form })
}

beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', 'test-secret')
  vi.clearAllMocks()
  for (const mock of Object.values(api)) mock.mockReset()
  auth.mockResolvedValue(session)
})

describe('my-articles routes', () => {
  it('need a session', async () => {
    auth.mockResolvedValue(null)
    const answers = await Promise.all([
      create(json('POST', { lang: 'it' })),
      save(json('PATCH', article), at('5')),
      remove(new NextRequest(`${URL_}?version=v`), at('5')),
      upload(image(), at('5')),
      preview(new Request(URL_), at('5')),
    ])
    expect(answers.map((r) => r.status)).toEqual([401, 401, 401, 401, 401])
    expect(await (await check()).json()).toEqual({ writer: false })
    for (const mock of Object.values(api)) expect(mock).not.toHaveBeenCalled()
  })

  it('create a draft in a known language only', async () => {
    api.createMyArticle.mockResolvedValue({ id: 5 })
    const made = await create(json('POST', { lang: 'it' }))
    expect([made.status, await made.json()]).toEqual([201, { id: 5 }])
    expect(api.createMyArticle).toHaveBeenCalledWith(session, 'it')
    expect((await create(json('POST', { lang: 'xx' }))).status).toBe(400)
  })

  it('offer the menu entry only to those WordPress lets write', async () => {
    api.fetchMyArticles.mockResolvedValueOnce({ articles: [] })
    expect(await (await check()).json()).toEqual({ writer: true })
    api.fetchMyArticles.mockRejectedValueOnce(new ReviewApiError('x', 403, 'x'))
    expect(await (await check()).json()).toEqual({ writer: false })
  })

  it('save, and pass a conflict on', async () => {
    api.saveMyArticle.mockResolvedValueOnce({ id: 5 })
    expect((await save(json('PATCH', article), at('5'))).status).toBe(200)
    expect(api.saveMyArticle).toHaveBeenCalledWith(session, 5, {
      ...article,
      action: 'save',
      publish_at: '',
      translate: false,
      lossless: false,
    })
    api.saveMyArticle.mockRejectedValueOnce(
      new ReviewApiError('x', 409, 'article_changed')
    )
    expect((await save(json('PATCH', article), at('5'))).status).toBe(409)
    expect((await save(json('PATCH', {}), at('5'))).status).toBe(400)
    expect((await save(json('PATCH', article), at('0x5'))).status).toBe(400)
  })

  it('delete a draft at the version it was read', async () => {
    api.deleteMyArticle.mockResolvedValue({ deleted: true })
    const at5 = (query: string) =>
      remove(new NextRequest(`${URL_}${query}`, { method: 'DELETE' }), at('5'))
    expect((await at5('')).status).toBe(400)
    expect((await at5('?version=v1')).status).toBe(200)
    expect(api.deleteMyArticle.mock.calls).toEqual([[session, 5, 'v1']])
    api.deleteMyArticle.mockRejectedValueOnce(
      new ReviewApiError('x', 409, 'article_not_deletable')
    )
    expect((await at5('?version=v1')).status).toBe(409)
  })

  it('upload an image with its description, and nothing else', async () => {
    api.uploadArticleImage.mockResolvedValue({ id: 9 })
    expect((await upload(image(), at('5'))).status).toBe(201)
    const form = api.uploadArticleImage.mock.calls[0][2] as FormData
    expect(form.get('alt')).toBe('A dove')
    expect((await upload(image('image/svg+xml'), at('5'))).status).toBe(400)
    expect((await upload(image('image/png', 0), at('5'))).status).toBe(400)
    const big = image('image/png', 5 * 1024 * 1024 + 1)
    expect((await upload(big, at('5'))).status).toBe(413)
    expect(api.uploadArticleImage).toHaveBeenCalledTimes(1)
  })

  it('preview only what WordPress confirms is the caller’s', async () => {
    api.fetchMyArticle.mockRejectedValueOnce(new ReviewApiError('x', 404, 'x'))
    expect((await preview(new Request(URL_), at('5'))).status).toBe(404)
    expect(enable).not.toHaveBeenCalled()

    api.fetchMyArticle.mockResolvedValue({ lang: 'it' })
    await expect(preview(new Request(URL_), at('5'))).rejects.toThrow(
      'redirect /it/blog/5'
    )
    expect(enable).toHaveBeenCalled()
    const [payload] = setCookie.mock.calls[0][1].split('.')
    expect(
      JSON.parse(Buffer.from(payload, 'base64url').toString())
    ).toMatchObject({
      id: 5,
      type: 'post',
    })
  })
})
