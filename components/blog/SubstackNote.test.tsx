// @vitest-environment happy-dom
import { NextIntlClientProvider } from 'next-intl'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import SubstackNote from './SubstackNote'
import de from '@/messages/de.json'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import fr from '@/messages/fr.json'
import it_ from '@/messages/it.json'
import pt from '@/messages/pt.json'

const URL = 'https://catholicdigitalcommons.substack.com/p/one'

describe('SubstackNote', () => {
  it.each([
    ['en', en, 'Originally published on Substack.'],
    ['it', it_, 'Pubblicato originariamente su Substack.'],
    ['es', es, 'Publicado originalmente en Substack.'],
    ['fr', fr, 'Publié à l’origine sur Substack.'],
    ['pt', pt, 'Publicado originalmente no Substack.'],
    ['de', de, 'Ursprünglich auf Substack veröffentlicht.'],
  ])('says so in %s, with a link', (locale, messages, text) => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider
        locale={locale}
        timeZone="UTC"
        messages={messages}
        onError={(error) => {
          throw error
        }}
      >
        <SubstackNote url={URL} />
      </NextIntlClientProvider>
    )
    const { body } = new DOMParser().parseFromString(html, 'text/html')
    expect(body.textContent).toBe(text)
    const link = body.querySelector('a')
    expect(link?.textContent).toBe('Substack')
    expect(link?.getAttribute('href')).toBe(URL)
  })
})
