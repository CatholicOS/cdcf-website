// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({
    href,
    locale,
    hrefLang,
    children,
  }: {
    href: string
    locale?: string
    hrefLang?: string
    children: ReactNode
  }) => (
    <a href={href} data-locale={locale} hrefLang={hrefLang}>
      {children}
    </a>
  ),
}))

import TranslationNote from './TranslationNote'
import type { TranslationOrigin } from '@/lib/wordpress/types'
import { locales, type Locale } from '@/src/i18n/routing'
import de from '@/messages/de.json'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import fr from '@/messages/fr.json'
import it_ from '@/messages/it.json'
import pt from '@/messages/pt.json'

const messages = { de, en, es, fr, it: it_, pt }

function show(page: Locale, origin: TranslationOrigin, substackUrl?: string) {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={page}
      timeZone="UTC"
      messages={messages[page]}
      onError={(error) => {
        throw error
      }}
    >
      <TranslationNote origin={origin} substackUrl={substackUrl} />
    </NextIntlClientProvider>
  )
}
const text = (html: string) =>
  new DOMParser().parseFromString(html, 'text/html').body.textContent

describe('TranslationNote', () => {
  it('names the original language and links to the original', () => {
    const html = show('en', { locale: 'it', path: '/blog/originale' })
    expect(text(html)).toBe(
      'Translated automatically from Italian. Read the original'
    )
    expect(html).toContain(
      '<a href="/blog/originale" data-locale="it" hrefLang="it">Read the original</a>'
    )
  })

  it('links to Substack when the original is there', () => {
    const url = 'https://catholicdigitalcommons.substack.com/p/one'
    const html = show('it', { locale: 'en', path: '/blog/one' }, url)
    const links = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelectorAll('a')
    expect([...links].map((a) => [a.getAttribute('href'), a.hreflang])).toEqual(
      [[url, 'en']]
    )
  })

  it('leaves the link out when the original is not public', () => {
    const html = show('en', { locale: 'it', path: null })
    expect(text(html)).toBe('Translated automatically from Italian.')
    expect(html).not.toContain('<a')
  })

  it.each([
    ['it', 'es', 'Tradotto automaticamente dallo spagnolo.'],
    ['it', 'en', "Tradotto automaticamente dall'inglese."],
    ['es', 'en', 'Traducido automáticamente del inglés.'],
    ['fr', 'en', "Traduit automatiquement de l'anglais."],
    ['pt', 'it', 'Traduzido automaticamente do italiano.'],
    ['de', 'en', 'Automatisch aus dem Englischen übersetzt.'],
  ] as const)('reads naturally in %s from %s', (page, locale, expected) => {
    expect(text(show(page, { locale, path: null }))).toBe(expected)
  })

  it.each(locales)('has a wording for every original in %s', (page) => {
    const notes = locales.map((locale) =>
      text(show(page, { locale, path: null }))
    )
    // The catch-all wording would repeat itself.
    expect(new Set(notes).size).toBe(locales.length)
  })
})
