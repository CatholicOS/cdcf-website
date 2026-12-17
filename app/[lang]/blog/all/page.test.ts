import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/blog-list', () => ({
  getBlogEntries: vi.fn(async () => []),
  groupByMonth: () => [],
}))
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}))
vi.mock('@/components/blog/ArticleIndex', () => ({ default: () => null }))

import SearchBox from '@/components/blog/SearchBox'
import { elements } from '@/components/testing/elements'
import AllArticlesPage from './page'

describe('/blog/all', () => {
  it('has a search box', async () => {
    const all = elements(
      await AllArticlesPage({ params: Promise.resolve({ lang: 'it' }) })
    )
    expect(all.filter((e) => e.type === SearchBox)).toHaveLength(1)
  })
})
