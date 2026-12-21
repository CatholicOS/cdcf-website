import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))
const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ auth }))
const fetchReaderLanguage = vi.hoisted(() => vi.fn())
const saveReaderLanguage = vi.hoisted(() => vi.fn())
vi.mock('@/lib/activity-api', () => ({
  fetchReaderLanguage,
  saveReaderLanguage,
}))

import { GET, PUT } from './route'
import { ReviewApiError } from '@/lib/review-api'

const session = { user: { email: 'a@example.org' } }
const put = (body: unknown) =>
  PUT(
    new NextRequest('http://localhost/api/me/reader-language', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  auth.mockReset()
  auth.mockResolvedValue(session)
  fetchReaderLanguage.mockReset()
  fetchReaderLanguage.mockResolvedValue({ lang: 'it', chosen: true })
  saveReaderLanguage.mockReset()
  saveReaderLanguage.mockResolvedValue({ lang: 'de', chosen: true })
})

describe('GET /api/me/reader-language', () => {
  it('returns the language', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ lang: 'it', chosen: true })
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
  })
})

describe('PUT /api/me/reader-language', () => {
  it('forwards lang, chosen and follow', async () => {
    const res = await put({ lang: 'de', chosen: true, follow: false })
    expect(res.status).toBe(200)
    expect(saveReaderLanguage).toHaveBeenCalledWith(session, {
      lang: 'de',
      chosen: true,
      follow: false,
    })
  })

  it('defaults chosen and follow to false', async () => {
    await put({ lang: 'it' })
    expect(saveReaderLanguage).toHaveBeenCalledWith(session, {
      lang: 'it',
      chosen: false,
      follow: false,
    })
  })

  it('rejects a body without a language', async () => {
    const res = await put({ chosen: true })
    expect(res.status).toBe(400)
    expect(saveReaderLanguage).not.toHaveBeenCalled()
  })

  it('needs a session', async () => {
    auth.mockResolvedValue(null)
    expect((await put({ lang: 'it' })).status).toBe(401)
  })

  it('passes a WordPress 400 through', async () => {
    saveReaderLanguage.mockRejectedValue(
      new ReviewApiError('no', 400, 'invalid_language')
    )
    expect((await put({ lang: 'xx' })).status).toBe(400)
  })
})
