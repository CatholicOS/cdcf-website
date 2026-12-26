// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/messages/en.json'

vi.mock('@/src/i18n/navigation', () => ({
  usePathname: () => '/blog/un-articolo',
}))

import ShareButtons from './ShareButtons'
import { buttonByText, click, renderDom } from '@/components/testing/renderDom'

const TITLE = 'Uno & due'
const ITALIAN = 'https://catholicdigitalcommons.org/it/blog/un-articolo'
let unmount = () => {}
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
})

function show(locale: string) {
  const view = renderDom(
    <NextIntlClientProvider locale={locale} messages={en}>
      {createElement(ShareButtons, { title: TITLE })}
    </NextIntlClientProvider>
  )
  unmount = view.unmount
  return view.container
}
const targets = (root: HTMLElement) =>
  [...root.querySelectorAll('a')].map((a) => decodeURIComponent(a.href))
const copyTo = (writeText: () => Promise<void>) =>
  vi.stubGlobal('navigator', { clipboard: { writeText } })

describe('ShareButtons', () => {
  it('shares the page in the language it is read in', () => {
    const links = targets(show('it'))
    expect(links).toHaveLength(5)
    for (const link of links) expect(link).toContain(ITALIAN)
  })

  it('has no language in the address of an English page', () => {
    for (const link of targets(show('en'))) {
      expect(link).toContain(
        'https://catholicdigitalcommons.org/blog/un-articolo'
      )
    }
  })

  it('sends title and address to WhatsApp', () => {
    const link = show('it').querySelector<HTMLAnchorElement>(
      'a[href^="https://wa.me/"]'
    )
    expect(new URL(link?.href ?? '').searchParams.get('text')).toBe(
      `${TITLE} ${ITALIAN}`
    )
  })

  it('copies the address and says so', async () => {
    const writeText = vi.fn(async () => {})
    copyTo(writeText)
    const root = show('it')
    click(buttonByText(root, 'Copy link'))
    await act(async () => {})
    expect(writeText).toHaveBeenCalledWith(ITALIAN)
    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      'Link copied'
    )
  })

  it('shows the address when it cannot be copied', async () => {
    copyTo(async () => {
      throw new Error('denied')
    })
    const root = show('it')
    click(buttonByText(root, 'Copy link'))
    await act(async () => {})
    expect(root.querySelector('[role="status"]')?.textContent).toBe(ITALIAN)
  })
})
