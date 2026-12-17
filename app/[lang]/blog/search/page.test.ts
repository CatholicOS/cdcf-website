import { beforeEach, describe, expect, it, vi } from 'vitest'

const searchBlog = vi.hoisted(() => vi.fn())
vi.mock('@/lib/blog-search', async (original) => ({
  ...(await original<typeof import('@/lib/blog-search')>()),
  searchBlog,
}))
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(
    async () => (key: string, values?: { query?: string }) =>
      values?.query ? `${key} ${values.query}` : key
  ),
}))
vi.mock('@/src/i18n/navigation', () => ({ Link: () => null }))

import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import SearchBox from '@/components/blog/SearchBox'
import BlogFeed from '@/components/sections/BlogFeed'
import { elements } from '@/components/testing/elements'
import { Link } from '@/src/i18n/navigation'
import SearchPage, { generateMetadata } from './page'

const props = (q?: string | string[], lang = 'it') => ({
  params: Promise.resolve({ lang }),
  searchParams: Promise.resolve({ q }),
})
/** The parts of the page for a query. */
async function show(q?: string | string[], lang?: string) {
  const all = elements(await SearchPage(props(q, lang)))
  const find = (type: unknown) => all.find((e) => e.type === type)?.props
  return {
    heading: find('h1')?.children,
    box: find(SearchBox),
    feed: find(BlogFeed),
    link: find(Link),
    text: all.map((e) => e.props.children).filter((c) => c === 'noResults'),
    notice: find(ArticlesUnavailable),
  }
}
const found = [{ kind: 'wp', post: { slug: 'a' }, byline: [], tags: [] }]

beforeEach(() => {
  searchBlog.mockReset()
  searchBlog.mockResolvedValue({ entries: found, unavailable: false })
})

describe('/blog/search', () => {
  it('shows the articles found, and the query in the box', async () => {
    const page = await show(' tools ')
    expect(searchBlog).toHaveBeenCalledWith('it', 'tools')
    expect(page.heading).toBe('resultsFor tools')
    expect(page.box).toEqual({ query: 'tools' })
    expect(page.feed?.entries).toBe(found)
    expect(page.feed?.substackLabels).toEqual({
      badge: 'substackBadge',
      language: 'inEnglish',
    })
    expect(page.text).toEqual([])
    expect(page.notice).toBeUndefined()
  })

  it('does not note the language on English pages', async () => {
    const { feed } = await show('tools', 'en')
    expect(feed?.substackLabels).toMatchObject({ language: null })
  })

  it.each([undefined, '', '  ', '?!'])(
    'shows just the box for %j',
    async (q) => {
      const page = await show(q)
      expect(searchBlog).not.toHaveBeenCalled()
      expect(page.heading).toBe('searchArticles')
      expect(page.box).toBeTruthy()
      expect(page.feed).toBeUndefined()
      expect(page.text).toEqual([])
    }
  )

  it('says so when nothing matches, and links to all articles', async () => {
    searchBlog.mockResolvedValue({ entries: [], unavailable: false })
    const page = await show('zzz')
    expect(page.text).toEqual(['noResults'])
    expect(page.link?.href).toBe('/blog/all')
    expect(page.feed).toBeUndefined()
  })

  it('says articles could not be loaded, not that none match', async () => {
    searchBlog.mockResolvedValue({ entries: [], unavailable: true })
    const page = await show('zzz')
    expect(page.notice).toEqual({ message: 'unavailable' })
    expect(page.text).toEqual([])
  })

  it('shows what it found with the notice', async () => {
    searchBlog.mockResolvedValue({ entries: found, unavailable: true })
    const page = await show('tools')
    expect(page.feed?.entries).toBe(found)
    expect(page.notice).toEqual({ message: 'unavailable' })
  })

  it('takes the first of several queries', async () => {
    await show(['one', 'two'])
    expect(searchBlog).toHaveBeenCalledWith('it', 'one')
  })

  it('cuts a long query', async () => {
    const { box } = await show('a'.repeat(300))
    expect(box).toEqual({ query: 'a'.repeat(200) })
    expect(searchBlog).toHaveBeenCalledWith('it', 'a'.repeat(200))
  })

  it('stays out of search engines', async () => {
    expect(await generateMetadata(props('tools'))).toEqual({
      title: 'resultsFor tools',
      robots: { index: false, follow: true },
    })
    expect((await generateMetadata(props())).title).toBe('searchArticles')
  })
})
