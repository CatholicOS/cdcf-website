import { describe, expect, it, vi } from 'vitest'

const getBlogEntries = vi.hoisted(() =>
  vi.fn(async () => ({ entries: [], unavailable: false }))
)
vi.mock('@/lib/blog-list', () => ({
  getBlogEntries,
  groupByMonth: () => [],
}))
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}))
vi.mock('@/components/blog/ArticleIndex', () => ({ default: () => null }))

import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import SearchBox from '@/components/blog/SearchBox'
import { elements } from '@/components/testing/elements'
import AllArticlesPage from './page'

describe('/blog/all', () => {
  it('has a search box', async () => {
    const all = elements(
      await AllArticlesPage({ params: Promise.resolve({ lang: 'it' }) })
    )
    expect(all.filter((e) => e.type === SearchBox)).toHaveLength(1)
    expect(all.filter((e) => e.type === ArticlesUnavailable)).toHaveLength(0)
  })

  it('says so when articles could not be loaded', async () => {
    getBlogEntries.mockResolvedValueOnce({ entries: [], unavailable: true })
    const all = elements(
      await AllArticlesPage({ params: Promise.resolve({ lang: 'it' }) })
    )
    expect(all.find((e) => e.type === ArticlesUnavailable)?.props).toEqual({
      message: 'unavailable',
    })
  })
})
