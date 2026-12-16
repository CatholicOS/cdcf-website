// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({
    href,
    className,
    children,
  }: {
    href: string
    className?: string
    children: ReactNode
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))

import TagLinks from './TagLinks'
import { renderDom } from '@/components/testing/renderDom'

let unmount = () => {}
afterEach(() => unmount())

function show({ tags, section, linked }: Parameters<typeof TagLinks>[0]) {
  const view = renderDom(
    <TagLinks tags={tags} section={section} linked={linked} />
  )
  unmount = view.unmount
  return view.container
}

describe('TagLinks', () => {
  it('links each tag to its page', () => {
    const root = show({ tags: [{ slug: 'community', name: 'comunità' }] })
    const links = [...root.querySelectorAll('a')]
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['comunità', '/blog/tag/community'],
    ])
  })

  it("sits above a card's title link, which covers the card", () => {
    const root = show({ tags: [{ slug: 'cdcf', name: 'CDCF' }] })
    const classes = root.querySelector('a')?.classList
    expect(classes?.contains('relative')).toBe(true)
    expect(classes?.contains('z-10')).toBe(true)
  })

  it('shows a section first, without a link', () => {
    const root = show({
      section: 'Foundation Updates',
      tags: [{ slug: 'cdcf', name: 'CDCF' }],
    })
    expect([...root.querySelectorAll('li')].map((e) => e.textContent)).toEqual([
      'Foundation Updates',
      'CDCF',
    ])
    expect(root.querySelectorAll('a')).toHaveLength(1)
  })

  it('names a tag without a page, unlinked', () => {
    const root = show({
      tags: [
        { slug: 'cdcf', name: 'CDCF' },
        { slug: 'secret', name: 'Secret' },
      ],
      linked: new Set(['cdcf']),
    })
    expect(root.textContent).toBe('CDCFSecret')
    expect([...root.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      'CDCF',
    ])
  })

  it('is nothing without tags or a section', () => {
    expect(show({ tags: [], section: null }).innerHTML).toBe('')
  })
})
