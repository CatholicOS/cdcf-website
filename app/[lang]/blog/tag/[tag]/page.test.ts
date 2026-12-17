import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getAuthors: vi.fn(async () => []),
  getSubstackAuthors: vi.fn(async () => []),
  getTagNames: vi.fn(async () => new Map()),
  getPosts: vi.fn(),
}))
vi.mock('@/lib/wordpress/api', () => api)
const getSubstackPosts = vi.hoisted(() => vi.fn())
vi.mock('@/lib/substack', () => ({ getSubstackPosts }))
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(
    async () => (key: string, values?: { tag?: string }) =>
      values?.tag ? `${key} ${values.tag}` : key
  ),
}))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
}))
vi.mock('@/src/i18n/navigation', () => ({ Link: () => null }))

import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import BlogFeed from '@/components/sections/BlogFeed'
import { elements } from '@/components/testing/elements'
import type { FeedEntry } from '@/lib/blog-list'
import TagPage, { generateMetadata } from './page'

const props = (tag: string, lang = 'it') => ({
  params: Promise.resolve({ lang, tag }),
})

beforeEach(() => {
  api.getPosts.mockResolvedValue([
    {
      slug: 'costruttori',
      date: '2026-06-06T00:00:00',
      tags: {
        nodes: [
          {
            name: 'codice aperto',
            slug: 'codice-aperto-it',
            translation: { slug: 'open-source' },
          },
        ],
      },
    },
    { slug: 'other', date: '2026-05-06T00:00:00', tags: { nodes: [] } },
  ])
  getSubstackPosts.mockResolvedValue([
    {
      url: 'tools',
      date: '2026-12-15T00:00:00Z',
      authors: [],
      tags: [{ slug: 'open-source', name: 'Open source' }],
    },
  ])
})

describe('/blog/tag/[tag]', () => {
  it('lists both kinds of article under the name in the language', async () => {
    const all = elements(await TagPage(props('open-source')))
    const entries = all.find((e) => e.type === BlogFeed)?.props
      .entries as FeedEntry[]
    expect(
      entries.map((e) => (e.kind === 'wp' ? e.post.slug : e.post.url))
    ).toEqual(['tools', 'costruttori'])
    expect(all.find((e) => e.type === 'h1')?.props.children).toBe(
      'taggedWith codice aperto'
    )
  })

  it.each(['nothing', 'codice-aperto-it', '%', '%E0%A4%A'])(
    'answers 404 for %s',
    async (tag) => {
      await expect(TagPage(props(tag))).rejects.toThrow('NOT_FOUND')
      await expect(generateMetadata(props(tag))).resolves.toEqual({})
    }
  )

  it('says articles could not be loaded instead of answering 404', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    api.getPosts.mockResolvedValue(null)
    const all = elements(await TagPage(props('codice-aperto-it')))
    expect(all.find((e) => e.type === ArticlesUnavailable)?.props).toEqual({
      message: 'unavailable',
    })
    expect(all.find((e) => e.type === BlogFeed)).toBeUndefined()
  })

  it('keeps a tag that may not exist out of search results', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    api.getPosts.mockResolvedValue(null)
    await expect(generateMetadata(props('codice-aperto-it'))).resolves.toEqual({
      robots: { index: false },
    })
  })

  it('shows the Substack articles with the notice', async () => {
    api.getPosts.mockResolvedValue(null)
    const all = elements(await TagPage(props('open-source')))
    expect(all.find((e) => e.type === BlogFeed)?.props.entries).toHaveLength(1)
    expect(all.some((e) => e.type === ArticlesUnavailable)).toBe(true)
  })

  it('keeps the WordPress articles when Substack has none', async () => {
    getSubstackPosts.mockResolvedValue([])
    await expect(TagPage(props('open-source'))).resolves.toBeTruthy()
  })

  it('describes the page under its one address', async () => {
    const meta = await generateMetadata(props('Open-Source'))
    expect(meta.title).toBe('taggedWith codice aperto')
    expect(meta.alternates?.canonical).toBe(
      'https://catholicdigitalcommons.org/it/blog/tag/open-source'
    )
  })
})
