// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

import BlogFeed from './BlogFeed'
import { renderDom } from '@/components/testing/renderDom'
import { mergeFeed } from '@/lib/blog-list'
import { SUBSTACK_URL, type SubstackPost } from '@/lib/substack'

let unmount = () => {}
afterEach(() => unmount())

const post = {
  title: 'On Substack',
  url: `${SUBSTACK_URL}/p/on-substack`,
  excerpt: 'A subtitle',
  authors: [{ name: 'Ben Roe', handle: null }],
  date: '2026-12-15T09:00:00.000Z',
} as SubstackPost

function show(language: string | null) {
  const view = renderDom(
    <BlogFeed
      entries={mergeFeed([], [post])}
      substackLabels={{ badge: 'Substack', language }}
    />
  )
  unmount = view.unmount
  return view.container
}
const englishTexts = (root: ParentNode) =>
  [...root.querySelectorAll('[lang="en"]')].map((e) => e.textContent)

describe('BlogFeed', () => {
  it('marks the title and excerpt of a Substack post as English on the other languages', () => {
    expect(englishTexts(show('In inglese'))).toEqual([
      'On Substack ↗',
      'A subtitle',
    ])
  })

  it('leaves the language out on English pages', () => {
    expect(englishTexts(show(null))).toEqual([])
  })
})
