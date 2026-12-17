// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ replace: vi.fn(), pathname: '/' }))
vi.mock('@/src/i18n/navigation', () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => nav.pathname,
}))

import LanguageSwitcher from './LanguageSwitcher'
import {
  buttonByText,
  byLabel,
  click,
  renderDom,
} from '@/components/testing/renderDom'

let unmount = () => {}
beforeEach(() => nav.replace.mockClear())
afterEach(() => {
  unmount()
  window.history.replaceState(null, '', '/')
})

/** Switch to Italian on the page at `url`. */
function switchOn(pathname: string, query: string) {
  nav.pathname = pathname
  window.history.replaceState(null, '', `${pathname}${query}`)
  const view = renderDom(<LanguageSwitcher />)
  unmount = view.unmount
  click(byLabel(view.container, 'Switch language'))
  click(buttonByText(view.container, 'Italiano'))
}

describe('LanguageSwitcher', () => {
  it('keeps the search on the results page', () => {
    switchOn('/blog/search', '?q=open%20source')
    expect(nav.replace).toHaveBeenCalledWith('/blog/search?q=open%20source', {
      locale: 'it',
    })
  })

  it('drops the query on any other page', () => {
    switchOn('/about', '?x=1')
    expect(nav.replace).toHaveBeenCalledWith('/about', { locale: 'it' })
  })
})
