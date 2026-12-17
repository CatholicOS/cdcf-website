// @vitest-environment happy-dom
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, describe, expect, it } from 'vitest'

import SearchBox from './SearchBox'
import { renderDom } from '@/components/testing/renderDom'
import itMessages from '@/messages/it.json'

let unmount = () => {}
afterEach(() => unmount())

function show(node: React.ReactNode) {
  const view = renderDom(node)
  unmount = view.unmount
  return {
    form: view.container.querySelector('form'),
    input: view.container.querySelector('input'),
  }
}

describe('SearchBox', () => {
  it('is a plain form that opens the results page', () => {
    const { form, input } = show(<SearchBox />)
    expect(form?.parentElement?.tagName).toBe('SEARCH')
    expect(form?.getAttribute('action')).toBe('/blog/search')
    expect(form?.getAttribute('method') ?? 'get').toBe('get')
    expect(form?.querySelector('button')?.textContent).toBe('Search')
    expect(input?.type).toBe('search')
    expect(input?.name).toBe('q')
    expect(input?.maxLength).toBe(200)
    expect(input?.getAttribute('aria-label')).toBe('Search articles')
    expect(input?.value).toBe('')
  })

  it("shows the query, and stays in the reader's language", () => {
    const { form, input } = show(
      <NextIntlClientProvider locale="it" messages={itMessages}>
        <SearchBox query="comunità" />
      </NextIntlClientProvider>
    )
    expect(form?.getAttribute('action')).toBe('/it/blog/search')
    expect(input?.value).toBe('comunità')
  })
})
