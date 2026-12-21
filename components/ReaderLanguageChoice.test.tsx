// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReaderLanguageChoice from './ReaderLanguageChoice'
import { renderDom } from '@/components/testing/renderDom'

let fetchMock: ReturnType<typeof vi.fn>
function stub(body: { lang: string; chosen: boolean }) {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'PUT'
      ? new Response(init.body as string, { status: 200 })
      : new Response(JSON.stringify(body), { status: 200 })
  )
  vi.stubGlobal('fetch', fetchMock)
}
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})
beforeEach(() => stub({ lang: 'it', chosen: true }))

const puts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PUT')
    .map(([, init]) => JSON.parse(init.body))

function pick(select: HTMLSelectElement, value: string) {
  act(() => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('ReaderLanguageChoice', () => {
  it('shows the chosen language selected', async () => {
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    expect(select.value).toBe('it')
    expect(select.labels?.[0]?.textContent).toBe('Notices in')
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      'The language I browse in',
      'English',
      'Italiano',
      'Español',
      'Français',
      'Português',
      'Deutsch',
    ])
  })

  it('selects the first entry when no language is chosen', async () => {
    stub({ lang: 'en', chosen: false })
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    expect((container.querySelector('select') as HTMLSelectElement).value).toBe(
      ''
    )
  })

  it('PUTs a chosen language', async () => {
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    pick(container.querySelector('select') as HTMLSelectElement, 'de')
    await act(async () => {})
    expect(puts()).toEqual([{ lang: 'de', chosen: true }])
  })

  it('follows the browsing language when the first entry is chosen', async () => {
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    pick(container.querySelector('select') as HTMLSelectElement, '')
    await act(async () => {})
    expect(puts()).toEqual([{ lang: 'en', chosen: false, follow: true }])
  })
})
