import { beforeEach, describe, expect, it, vi } from 'vitest'

const redirect = vi.fn((path: string) => {
  throw new Error(`REDIRECT:${path}`)
})
const enable = vi.fn()
const set = vi.fn()

vi.mock('next/navigation', () => ({ redirect: (p: string) => redirect(p) }))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ enable }),
  cookies: async () => ({ set }),
}))

import { GET } from './route'

function req(query: string) {
  return {
    nextUrl: new URL(`http://localhost/api/preview?${query}`),
  } as unknown as Parameters<typeof GET>[0]
}

describe('/api/preview route bases', () => {
  beforeEach(() => {
    vi.stubEnv('WP_PREVIEW_SECRET', 's3cret')
    redirect.mockClear()
  })

  it.each([
    ['event', '/events/42'],
    ['event_series', '/events/series/42'],
    ['acad_collab', '/academic-collaborations/42'],
  ])('redirects %s to %s', async (type, path) => {
    await expect(GET(req(`secret=s3cret&id=42&type=${type}`))).rejects.toThrow(
      `REDIRECT:${path}`
    )
  })

  it('prefixes non-default locales', async () => {
    await expect(
      GET(req('secret=s3cret&id=42&type=event&lang=it'))
    ).rejects.toThrow('REDIRECT:/it/events/42')
  })
})
