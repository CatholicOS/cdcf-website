import type { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/wordpress/api', () => ({
  getAllPages: vi.fn(async () => []),
  getPostsForSitemap: vi.fn(async () => []),
  getProjectsForSitemap: vi.fn(async () => []),
  getAcademicCollaborationsForSitemap: vi.fn(async () => []),
  getEventsForSitemap: vi.fn(async () => []),
  getEventSeriesForSitemap: vi.fn(async () => []),
}))
vi.mock('@/lib/author-directory', () => ({
  getAuthorDirectory: vi.fn(async () => []),
}))
const getBlogEntries = vi.hoisted(() => vi.fn())
vi.mock('@/lib/blog-list', async (original) => ({
  ...(await original<typeof import('@/lib/blog-list')>()),
  getBlogEntries,
}))

import { GET } from './route'

const entry = (...slugs: string[]) => ({
  tags: slugs.map((slug) => ({ slug, name: slug })),
})

/** The sitemap's entries for tag pages, as text. */
async function tagEntries(lang: string) {
  const response = await GET({} as NextRequest, {
    params: Promise.resolve({ lang }),
  })
  const urls = (await response.text()).split('<url>').slice(1)
  return urls.filter((url) => url.includes('/blog/tag/'))
}

beforeEach(() => {
  getBlogEntries.mockImplementation(async (lang: string) =>
    lang === 'en' || lang === 'it'
      ? [entry('cdcf', 'étude'), entry('cdcf')]
      : [entry('cdcf')]
  )
})

describe('/api/sitemap/[lang] tags', () => {
  it('lists each tag of the language once', async () => {
    const entries = await tagEntries('it')
    expect(entries.map((e) => /<loc>(.*)<\/loc>/.exec(e)?.[1])).toEqual([
      'https://catholicdigitalcommons.org/it/blog/tag/cdcf',
      'https://catholicdigitalcommons.org/it/blog/tag/%C3%A9tude',
    ])
    expect(entries[0]).toContain('<priority>0.3</priority>')
    expect(await tagEntries('fr')).toHaveLength(1)
  })

  it('offers only the languages that have the tag', async () => {
    const [cdcf, etude] = await tagEntries('it')
    const languages = (e: string) =>
      [...e.matchAll(/hreflang="(\w+)"/g)].map((m) => m[1]).sort()
    expect(languages(etude)).toEqual(['en', 'it'])
    expect(languages(cdcf)).toHaveLength(6)
  })

  it('has no tag pages when there are no articles', async () => {
    getBlogEntries.mockResolvedValue([])
    expect(await tagEntries('en')).toEqual([])
  })
})
