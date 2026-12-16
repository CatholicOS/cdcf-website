// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}))
vi.mock('./LanguageSwitcher', () => ({ default: () => null }))
vi.mock('./AuthButton', () => ({ default: () => null }))
vi.mock('./LocalizedPaths', () => ({
  useLocalizedHref: () => (href: string) => href,
}))

import Header from './Header'
import { byLabel, click, renderDom } from '@/components/testing/renderDom'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('Header mobile menu', () => {
  it('keeps the closed menu out of the tab order and reports its state', () => {
    const { container } = renderDom(<Header />)
    const toggle = byLabel(container, 'Toggle menu')
    const panel = container.querySelector('#mobile-menu')
    expect(toggle?.getAttribute('aria-controls')).toBe('mobile-menu')

    expect(panel?.hasAttribute('inert')).toBe(true)
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')

    click(toggle)
    expect(panel?.hasAttribute('inert')).toBe(false)
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')

    click(toggle)
    expect(panel?.hasAttribute('inert')).toBe(true)
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
  })
})
