// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}))
vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

import ArticleIndex from './ArticleIndex'
import { renderDom } from '@/components/testing/renderDom'
import { groupByMonth, mergeFeed } from '@/lib/blog-list'
import { SUBSTACK_URL, type SubstackPost } from '@/lib/substack'
import type { WPPost } from '@/lib/wordpress/types'

let unmount = () => {}
afterEach(() => unmount())

const years = groupByMonth(
  mergeFeed(
    [
      {
        title: 'Newest',
        slug: 'newest',
        dateGmt: '2027-01-03T09:00:00',
        author: { node: { name: 'Ann Lee' } },
      },
      {
        title: 'Oldest',
        slug: 'oldest',
        dateGmt: '2026-06-06T09:00:00',
        author: null,
      },
    ] as unknown as WPPost[],
    [
      {
        title: 'On Substack',
        url: `${SUBSTACK_URL}/p/on-substack`,
        authors: [{ name: 'Ben Roe', handle: null }],
        date: '2026-12-15T09:00:00.000Z',
      } as SubstackPost,
    ]
  )
)

async function show(locale = 'en', groups = years) {
  const view = renderDom(await ArticleIndex({ years: groups, locale }))
  unmount = view.unmount
  return view.container
}
const row = (root: ParentNode, title: string) =>
  [...root.querySelectorAll('li')].find((li) => li.textContent?.includes(title))
const texts = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((e) => e.textContent)

describe('ArticleIndex', () => {
  it('links to each year', async () => {
    const root = await show()
    expect(root.textContent).toContain('jumpTo')
    const jumps = [...root.querySelectorAll('a[href^="#"]')]
    expect(jumps.map((a) => a.getAttribute('href'))).toEqual(['#2027', '#2026'])
  })

  it('heads years and months, newest first, each with its anchor', async () => {
    const root = await show()
    expect([...root.querySelectorAll('[id]')].map((e) => e.id)).toEqual([
      '2027',
      '2027-01',
      '2026',
      '2026-12',
      '2026-06',
    ])
    expect(texts(root, 'h2')).toEqual(['2027', '2026'])
    expect(texts(root, 'h3')).toEqual(['January', 'December', 'June'])
  })

  it("names months in the page's language", async () => {
    expect(texts(await show('it'), 'h3')).toEqual([
      'gennaio',
      'dicembre',
      'giugno',
    ])
  })

  it('lists an article with its day and author', async () => {
    const item = row(await show(), 'Newest')
    expect(item?.querySelector('a')?.getAttribute('href')).toBe('/blog/newest')
    const time = item?.querySelector('time')
    expect(time?.getAttribute('datetime')).toBe('2027-01-03')
    expect(time?.textContent).toBe('3')
    expect(item?.textContent).toContain('Ann Lee')
    expect(item?.textContent).not.toContain('substackBadge')
  })

  it('links a Substack post out and says where it is', async () => {
    const item = row(await show(), 'On Substack')
    expect(item?.querySelector('a')?.getAttribute('href')).toBe(
      `${SUBSTACK_URL}/p/on-substack`
    )
    expect(item?.textContent).toContain('Ben Roe')
    expect(item?.textContent).toContain('substackBadge')
    expect(item?.textContent).not.toContain('inEnglish')
  })

  it('marks a Substack post as English on the other languages', async () => {
    const root = await show('it')
    expect(row(root, 'On Substack')?.textContent).toContain('inEnglish')
    expect(row(root, 'Newest')?.textContent).not.toContain('inEnglish')
  })

  it('gives the language of a Substack title on the other languages only', async () => {
    const lang = (root: ParentNode, title: string) =>
      row(root, title)?.querySelector('a')?.getAttribute('lang')
    const italian = await show('it')
    expect(lang(italian, 'On Substack')).toBe('en')
    expect(lang(italian, 'Newest')).toBeNull()
    unmount()
    expect(lang(await show('en'), 'On Substack')).toBeNull()
  })

  it('lists an article without an author', async () => {
    expect(row(await show(), 'Oldest')?.textContent).toBe('6Oldest')
  })

  it('says so when there are no articles', async () => {
    const root = await show('en', [])
    expect(root.textContent).toContain('noArticles')
    expect(root.textContent).not.toContain('jumpTo')
  })
})
