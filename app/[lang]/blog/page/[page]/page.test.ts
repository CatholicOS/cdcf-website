import { beforeEach, describe, expect, it, vi } from 'vitest'

const getPage = vi.hoisted(() => vi.fn())
const getPosts = vi.hoisted(() =>
  vi.fn(async (): Promise<unknown[] | null> => [])
)
const sevenPosts = Array.from({ length: 7 }, (_, i) => ({
  slug: `p${i}`,
  date: '2026-06-06T00:00:00',
}))
vi.mock('@/lib/wordpress/api', () => ({
  getPage,
  getAuthors: vi.fn(async () => []),
  getSubstackAuthors: vi.fn(async () => []),
  getTagNames: vi.fn(async () => new Map()),
  getPosts,
  getLocalizedPagePaths: vi.fn(async (lang: string) =>
    lang === 'it' ? { '/blog': '/blog-2' } : {}
  ),
}))
vi.mock('@/lib/substack', () => ({ getSubstackPosts: vi.fn(async () => []) }))
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
}))
const permanentRedirect = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('REDIRECT')
  })
)
vi.mock('@/src/i18n/navigation', () => ({
  Link: () => null,
  permanentRedirect,
}))

import { elements } from '@/components/testing/elements'
import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import SearchBox from '@/components/blog/SearchBox'
import BlogListPage, { generateMetadata } from './page'

const props = (page: string, lang = 'en') => ({
  params: Promise.resolve({ lang, page }),
})

beforeEach(() => {
  getPosts.mockReset()
  getPosts.mockResolvedValue(sevenPosts)
  getPage.mockResolvedValue({ title: 'Il Blog', blogFields: { maxPosts: 6 } })
})

describe('/blog/page/[page]', () => {
  it.each(['abc', '0', '02', '-1', '1e3', '3', '999'])(
    'answers 404 for %s',
    async (page) => {
      await expect(BlogListPage(props(page))).rejects.toThrow('NOT_FOUND')
      await expect(generateMetadata(props(page))).resolves.toEqual({})
    }
  )

  it('sends page 1 to the Blog page itself', async () => {
    await expect(BlogListPage(props('1', 'it'))).rejects.toThrow('REDIRECT')
    expect(permanentRedirect).toHaveBeenCalledWith({
      href: '/blog-2',
      locale: 'it',
    })
  })

  it('renders page 2, even when the Blog page cannot be read', async () => {
    await expect(BlogListPage(props('2'))).resolves.toBeTruthy()
    getPage.mockResolvedValue(null)
    await expect(BlogListPage(props('2'))).resolves.toBeTruthy()
  })

  it('says articles could not be loaded instead of answering 404', async () => {
    getPosts.mockResolvedValueOnce(null)
    const all = elements(await BlogListPage(props('3')))
    expect(all.find((e) => e.type === ArticlesUnavailable)?.props).toEqual({
      message: 'unavailable',
    })
  })

  it('keeps a page that may not exist out of search results', async () => {
    getPosts.mockResolvedValue(null)
    await expect(generateMetadata(props('3'))).resolves.toEqual({
      title: 'Il Blog – pageOf',
      robots: { index: false },
    })
  })

  it.each(['9'.repeat(309), '9007199254740993'])(
    'answers 404 for %s even while articles cannot be loaded',
    async (page) => {
      getPosts.mockResolvedValue(null)
      await expect(BlogListPage(props(page))).rejects.toThrow('NOT_FOUND')
      await expect(generateMetadata(props(page))).resolves.toEqual({})
    }
  )

  it('has no notice when the articles are there', async () => {
    const all = elements(await BlogListPage(props('2')))
    expect(all.some((e) => e.type === ArticlesUnavailable)).toBe(false)
  })

  it('has a search box', async () => {
    const all = elements(await BlogListPage(props('2')))
    expect(all.filter((e) => e.type === SearchBox)).toHaveLength(1)
  })

  it('describes the page under its own address', async () => {
    const it = await generateMetadata(props('2', 'it'))
    expect(it.title).toBe('Il Blog – pageOf')
    expect(it.alternates?.canonical).toBe(
      'https://catholicdigitalcommons.org/it/blog/page/2'
    )
    const en = await generateMetadata(props('2'))
    expect(en.alternates?.canonical).toBe(
      'https://catholicdigitalcommons.org/blog/page/2'
    )
  })
})
