import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { locales } from '@/src/i18n/routing'

type Texts = { [key: string]: string | Texts }

const read = (locale: string): Record<string, Texts> =>
  JSON.parse(
    readFileSync(join(process.cwd(), `messages/${locale}.json`), 'utf8')
  )

/** `errors.date` and so on, with the placeholders of each text. */
const keys = (texts: Texts, prefix = ''): string[] =>
  Object.entries(texts).flatMap(([key, text]) =>
    typeof text === 'string'
      ? `${prefix}${key} ${(text.match(/\{\w+\}|<\w+>/g) ?? []).sort()}`
      : keys(text, `${prefix}${key}.`)
  )

// The editor and the pages around it show either; the types only know those
// of articles (components/articles/EditorKind.tsx).
describe.each(locales)('the event texts in %s', (locale) => {
  const messages = read(locale)

  it('have every key of those for articles', () => {
    expect(keys(messages.EventEditor)).toEqual(
      expect.arrayContaining(keys(messages.ArticleEditor))
    )
    // Nothing of an event is edited on Substack.
    expect(keys(messages.MyEvents)).toEqual(
      expect.arrayContaining(
        keys(messages.MyArticles).filter((key) => !key.startsWith('onSubstack'))
      )
    )
  })

  it('do not call an event an article', () => {
    const texts = JSON.stringify([messages.EventEditor, messages.MyEvents])
    expect(texts).not.toMatch(/article|arti[ck]el|articol|art[ií]cul|artigo/i)
  })

  it('have the same keys as in English', () => {
    const english = read('en')
    for (const part of ['EventEditor', 'MyEvents']) {
      expect(keys(messages[part])).toEqual(keys(english[part]))
    }
  })
})
