// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderDom } from '@/components/testing/renderDom'

const path = vi.hoisted(() => ({ value: '' }))
vi.mock('next/navigation', () => ({ usePathname: () => path.value }))

import PreviewBanner from './PreviewBanner'

it.each([
  ['/blog/42', '', true],
  ['/it/blog/42', 'my-post', true],
  ['/blog/my-post', 'my-post', true],
  ['/blog/my-post', '', false],
  ['/blog/other', 'my-post', false],
  ['/', '', false],
])('on %s with slug "%s": %s', (pathname, slug, shown) => {
  path.value = pathname
  const view = renderDom(<PreviewBanner id={42} slug={slug} />)
  expect(view.container.textContent !== '').toBe(shown)
  view.unmount()
})
