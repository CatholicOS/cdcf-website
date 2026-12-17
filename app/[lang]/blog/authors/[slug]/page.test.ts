import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getAuthors: vi.fn(),
  getSubstackAuthors: vi.fn(),
  getPostsByAuthor: vi.fn(),
  getTeamMemberProfile: vi.fn(async () => null),
  getTagNames: vi.fn(async () => new Map([['intro', 'introduzione']])),
}))
vi.mock('@/lib/wordpress/api', () => api)
const getSubstackPosts = vi.hoisted(() => vi.fn())
vi.mock('@/lib/substack', () => ({ getSubstackPosts }))
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
}))
vi.mock('@/src/i18n/navigation', () => ({ Link: () => null }))

import { Children, isValidElement, type ReactNode } from 'react'
import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import BlogFeed from '@/components/sections/BlogFeed'
import { elements } from '@/components/testing/elements'
import JsonLd from '@/components/JsonLd'
import AuthorPage from './page'
import type { FeedEntry } from '@/lib/blog-list'

const base = { nickname: null, firstName: null, lastName: null }

/** The entries given to the page's article list, if it has one. */
function feedEntries(node: ReactNode): FeedEntry[] | undefined {
  if (!isValidElement<{ entries?: FeedEntry[]; children?: ReactNode }>(node)) {
    return undefined
  }
  if (node.type === BlogFeed) return node.props.entries
  return Children.toArray(node.props.children)
    .map(feedEntries)
    .find((entries) => entries !== undefined)
}

/** The structured data the page gives search engines about the author. */
async function structuredPerson(slug: string) {
  const page = await AuthorPage({
    params: Promise.resolve({ lang: 'en', slug }),
  })
  const script = Children.toArray(page.props.children).find(
    (child) => isValidElement(child) && child.type === JsonLd
  )
  return isValidElement<{ data: { mainEntity: Record<string, unknown> } }>(
    script
  )
    ? script.props.data.mainEntity
    : undefined
}

/** The entries of an author page's article list, in order. */
async function entriesOf(slug: string, lang = 'en') {
  return feedEntries(
    await AuthorPage({ params: Promise.resolve({ lang, slug }) })
  )
}

/** The addresses of the listed articles, in order. */
async function listed(slug: string, lang = 'en') {
  return (await entriesOf(slug, lang))?.map((e) =>
    e.kind === 'wp' ? e.post.slug : e.post.url
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getAuthors.mockResolvedValue([
    { ...base, databaseId: 1, name: 'Ann Lee', slug: 'ann_login' },
  ])
  api.getSubstackAuthors.mockResolvedValue([
    { ...base, databaseId: 1, name: 'Ann Lee', handle: 'ann' },
    { ...base, databaseId: 2, name: 'Ben Roe', handle: 'ben' },
  ])
  api.getPostsByAuthor.mockResolvedValue([
    { slug: 'june', date: '2026-06-06T00:00:00' },
  ])
  getSubstackPosts.mockResolvedValue([
    {
      url: 'dec',
      date: '2026-12-09T00:00:00Z',
      authors: [{ name: 'A', handle: 'ann' }],
    },
    {
      url: 'nov',
      date: '2026-11-01T00:00:00Z',
      authors: [{ name: 'B', handle: 'ben' }],
      tags: [{ slug: 'intro', name: 'intro' }],
    },
    {
      url: 'may',
      date: '2026-05-01T00:00:00Z',
      authors: [{ name: 'A', handle: 'ann' }],
    },
  ])
})

describe('/blog/authors/[slug]', () => {
  it('lists both kinds of article, newest first', async () => {
    expect(await listed('ann-lee')).toEqual(['dec', 'june', 'may'])
  })

  it('shows someone who only writes on Substack', async () => {
    expect(await listed('ben-roe', 'it')).toEqual(['nov'])
    expect(api.getPostsByAuthor).not.toHaveBeenCalled()
  })

  it('names tags in the language of the page', async () => {
    const [entry] = (await entriesOf('ben-roe', 'it')) ?? []
    expect(entry.tags).toEqual([{ slug: 'intro', name: 'introduzione' }])
    expect(api.getTagNames).toHaveBeenCalledWith('it')
  })

  it('says articles could not be loaded, not that there are none', async () => {
    api.getPostsByAuthor.mockResolvedValue(null)
    const all = elements(
      await AuthorPage({
        params: Promise.resolve({ lang: 'en', slug: 'ann-lee' }),
      })
    )
    expect(all.find((e) => e.type === ArticlesUnavailable)?.props).toEqual({
      message: 'unavailable',
    })
    expect(all.some((e) => e.props.children === 'noArticles')).toBe(false)
    expect(await listed('ann-lee')).toEqual(['dec', 'may'])
  })

  it('has no notice when the articles are there', async () => {
    const all = elements(
      await AuthorPage({
        params: Promise.resolve({ lang: 'en', slug: 'ann-lee' }),
      })
    )
    expect(all.some((e) => e.type === ArticlesUnavailable)).toBe(false)
  })

  it('keeps the WordPress articles when Substack has none', async () => {
    getSubstackPosts.mockResolvedValue([])
    expect(await listed('ann-lee')).toEqual(['june'])
  })

  it('describes the author to search engines with the bio text', async () => {
    api.getSubstackAuthors.mockResolvedValue([
      {
        ...base,
        databaseId: 2,
        name: 'Ben Roe',
        handle: 'ben',
        description: 'Writes software.\n\nLives in Rome.',
      },
    ])
    expect((await structuredPerson('ben-roe'))?.description).toBe(
      'Writes software. Lives in Rome.'
    )
  })

  it('answers 404 for anyone else', async () => {
    await expect(listed('nobody')).rejects.toThrow('NOT_FOUND')
  })
})
