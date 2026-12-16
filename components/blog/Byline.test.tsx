// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

import Byline from './Byline'
import { renderDom } from '@/components/testing/renderDom'

let unmount = () => {}
afterEach(() => unmount())

describe('Byline', () => {
  it('links the people who have a page and names the others', () => {
    const view = renderDom(
      <Byline
        people={[
          { name: 'Ann Lee', href: '/blog/authors/ann-lee' },
          { name: 'Ben Roe', href: null },
        ]}
      />
    )
    unmount = view.unmount
    expect(view.container.textContent).toBe('Ann Lee, Ben Roe')
    const links = [...view.container.querySelectorAll('a')]
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Ann Lee', '/blog/authors/ann-lee'],
    ])
  })
})
