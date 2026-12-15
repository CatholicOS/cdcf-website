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

import BlogNav from './BlogNav'
import { renderDom } from '@/components/testing/renderDom'

let unmount = () => {}
afterEach(() => unmount())

async function show(props: Parameters<typeof BlogNav>[0]) {
  const view = renderDom(await BlogNav(props))
  unmount = view.unmount
  return view.container
}
const hrefs = (root: ParentNode) =>
  [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'))

describe('BlogNav', () => {
  it('offers more articles and the index on the first page', async () => {
    const root = await show({ page: 1, totalPages: 2, years: [2027, 2026] })
    expect(hrefs(root)).toEqual([
      '/blog/page/2',
      '/blog/all',
      '/blog/all#2027',
      '/blog/all#2026',
    ])
    expect(root.textContent).toContain('seeMore')
  })

  it('offers only the index when everything fits on one page', async () => {
    const root = await show({ page: 1, totalPages: 1, years: [2026] })
    expect(hrefs(root)).toEqual(['/blog/all', '/blog/all#2026'])
    expect(root.textContent).not.toContain('seeMore')
  })

  it("goes back from page 2 to the Blog page's own path", async () => {
    const root = await show({ page: 2, totalPages: 3, blogPath: '/blog-2' })
    expect(hrefs(root)).toEqual(['/blog-2', '/blog/page/3'])
    const nav = root.querySelector('nav')
    expect(nav?.getAttribute('aria-label')).toBe('pagination')
    expect(nav?.textContent).toContain('pageOf')
  })

  it('has no Next on the last page', async () => {
    const root = await show({ page: 3, totalPages: 3, blogPath: '/blog-2' })
    expect(hrefs(root)).toEqual(['/blog/page/2'])
    expect(root.textContent).not.toContain('nextPage')
  })
})
