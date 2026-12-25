import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', () => ({
  draftMode: vi.fn(),
  cookies: vi.fn(),
}))

import { cookies, draftMode } from 'next/headers'
import {
  activePreviewId,
  getPreviewTarget,
  PREVIEW_MAX_AGE,
  previewMatchesSlug,
  serializePreviewCookie,
  type PreviewTarget,
} from './preview'

const draftModeMock = vi.mocked(draftMode)
const cookiesMock = vi.mocked(cookies)

function setup(isEnabled: boolean, cookieValue?: string) {
  draftModeMock.mockResolvedValue({ isEnabled } as never)
  cookiesMock.mockResolvedValue({
    get: () => (cookieValue === undefined ? undefined : { value: cookieValue }),
  } as never)
}

beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', 'test-secret')
  draftModeMock.mockReset()
  cookiesMock.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('previewMatchesSlug', () => {
  const target: PreviewTarget = { id: 825, type: 'post', slug: 'hello' }

  it('matches the stored slug', () => {
    expect(previewMatchesSlug(target, 'hello')).toBe(true)
  })

  it('matches the numeric id (slugless new draft)', () => {
    expect(previewMatchesSlug({ ...target, slug: '' }, '825')).toBe(true)
  })

  it('returns false for an unrelated slug', () => {
    expect(previewMatchesSlug(target, 'other')).toBe(false)
  })
})

describe('getPreviewTarget', () => {
  it('returns null when draft mode is disabled (cookie not even read)', async () => {
    setup(false, serializePreviewCookie({ id: 1, type: 'post', slug: 'x' }))
    expect(await getPreviewTarget()).toBeNull()
  })

  it('returns null when draft mode is on but no cookie', async () => {
    setup(true, undefined)
    expect(await getPreviewTarget()).toBeNull()
  })

  it('parses a valid cookie', async () => {
    setup(true, serializePreviewCookie({ id: 42, type: 'post', slug: 'hi' }))
    expect(await getPreviewTarget()).toEqual({
      id: 42,
      type: 'post',
      slug: 'hi',
    })
  })

  it('refuses a cookie changed to another post, or not signed', async () => {
    const target = { id: 42, type: 'post', slug: '' }
    const [payload, signature] = serializePreviewCookie(target).split('.')
    const other = Buffer.from(
      Buffer.from(payload, 'base64url').toString().replace('42', '43')
    ).toString('base64url')
    for (const forged of [
      `${other}.${signature}`,
      `${other}.`,
      other,
      `${payload}.x`,
      '',
      '.',
      JSON.stringify(target),
    ]) {
      setup(true, forged)
      expect(await getPreviewTarget()).toBeNull()
    }
  })

  it('refuses every cookie when there is no signing key', async () => {
    vi.stubEnv('AUTH_SECRET', '')
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    setup(true, serializePreviewCookie({ id: 42, type: 'post', slug: '' }))
    expect(await getPreviewTarget()).toBeNull()
    expect(spy).toHaveBeenCalled()
  })

  it('ends after an hour, even if the browser keeps the cookie', async () => {
    vi.useFakeTimers()
    setup(true, serializePreviewCookie({ id: 42, type: 'post', slug: '' }))
    vi.advanceTimersByTime(PREVIEW_MAX_AGE * 1000 - 1)
    expect(await getPreviewTarget()).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(await getPreviewTarget()).toBeNull()
  })

  it('returns null for an id that is not one', async () => {
    setup(true, serializePreviewCookie({ id: 0, type: 'post', slug: '' }))
    expect(await getPreviewTarget()).toBeNull()
  })
})

describe('activePreviewId', () => {
  let cookie: string
  beforeEach(() => {
    cookie = serializePreviewCookie({ id: 825, type: 'post', slug: 'hello' })
  })

  it('returns the draft id when previewing this type at this slug or id', async () => {
    setup(true, cookie)
    expect(await activePreviewId('post', 'hello')).toBe(825)
    expect(await activePreviewId('post', '825')).toBe(825)
  })

  it('returns null outside draft mode', async () => {
    setup(false, cookie)
    expect(await activePreviewId('post', 'hello')).toBeNull()
  })

  it('returns null for another type or another slug', async () => {
    setup(true, cookie)
    expect(await activePreviewId('page', 'hello')).toBeNull()
    expect(await activePreviewId('post', 'other')).toBeNull()
  })

  it.each(['event', 'event_series'])('matches %s previews', async (type) => {
    setup(true, serializePreviewCookie({ id: 77, type, slug: 'x' }))
    expect(await activePreviewId(type, 'x')).toBe(77)
    expect(await activePreviewId(type, '77')).toBe(77)
    expect(await activePreviewId('post', 'x')).toBeNull()
  })
})
