// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderDom } from '@/components/testing/renderDom'

const path = vi.hoisted(() => ({ value: '' }))
vi.mock('@/src/i18n/navigation', () => ({ usePathname: () => path.value }))

import PreviewBanner from './PreviewBanner'

it.each([
  ['/blog/42', 'post', '', true],
  ['/blog/my-post', 'post', 'my-post', true],
  ['/blog/caf%C3%A9', 'post', 'café', true],
  ['/42', 'page', '', true],
  ['/events/series/42', 'event_series', '', true],
  ['/blog/my-post', 'post', '', false],
  ['/blog/other', 'post', 'my-post', false],
  ['/blog/hello', 'project', 'hello', false],
  ['/blog/42', 'page', '', false],
  ['/', 'page', '', false],
])('on %s for a %s with slug "%s": %s', (pathname, type, slug, shown) => {
  path.value = pathname
  const view = renderDom(<PreviewBanner target={{ id: 42, type, slug }} />)
  expect(view.container.textContent !== '').toBe(shown)
  view.unmount()
})
