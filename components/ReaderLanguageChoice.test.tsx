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

  it('stays disabled until the stored choice has been read', async () => {
    let answer: (r: Response) => void = () => {}
    fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          if (init?.method === 'PUT') resolve(new Response('{}'))
          else answer = resolve
        })
    )
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    expect(select.disabled).toBe(true)
    await act(async () => {
      answer(new Response(JSON.stringify({ lang: 'it', chosen: true })))
    })
    expect(select.disabled).toBe(false)
    expect(select.value).toBe('it')
  })

  it('is enabled after a failed read', async () => {
    fetchMock = vi.fn(async () => new Response('', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    expect(select.disabled).toBe(false)
  })

  it('takes no other choice while a save is pending, then keeps it', async () => {
    let saved: (r: Response) => void = () => {}
    fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          if (init?.method === 'PUT') saved = resolve
          else
            resolve(new Response(JSON.stringify({ lang: 'it', chosen: true })))
        })
    )
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    pick(select, 'de')
    expect(select.disabled).toBe(true)
    expect(select.value).toBe('de')
    await act(async () => {
      saved(new Response(JSON.stringify({ lang: 'de', chosen: true })))
    })
    expect(select.disabled).toBe(false)
    expect(select.value).toBe('de')
    expect(puts()).toEqual([{ lang: 'de', chosen: true }])
  })

  it('goes back to the earlier value when the save fails', async () => {
    fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Response('', { status: 500 })
        : new Response(JSON.stringify({ lang: 'it', chosen: true }))
    )
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    pick(select, 'de')
    await act(async () => {})
    expect(select.value).toBe('it')
    expect(select.disabled).toBe(false)
  })

  it('goes back to the earlier value when the save answers another state', async () => {
    fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Response(JSON.stringify({ lang: 'de', chosen: false }))
        : new Response(JSON.stringify({ lang: 'it', chosen: true }))
    )
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    pick(select, 'de')
    await act(async () => {})
    expect(select.value).toBe('it')
    expect(select.disabled).toBe(false)
  })

  it('keeps a pending save across the menu closing and reopening', async () => {
    let saved: (r: Response) => void = () => {}
    fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          if (init?.method === 'PUT') saved = resolve
          else
            resolve(new Response(JSON.stringify({ lang: 'it', chosen: true })))
        })
    )
    vi.stubGlobal('fetch', fetchMock)
    const first = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    pick(first.container.querySelector('select') as HTMLSelectElement, 'de')
    first.unmount()

    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    expect(select.disabled).toBe(true)
    expect(select.value).toBe('de')
    pick(select, 'fr')
    expect(puts()).toEqual([{ lang: 'de', chosen: true }])

    await act(async () => {
      saved(new Response(JSON.stringify({ lang: 'de', chosen: true })))
    })
    expect(select.disabled).toBe(false)
    expect(select.value).toBe('de')
  })

  it('a reopened menu shows the earlier value when the pending save fails', async () => {
    let saved: (r: Response) => void = () => {}
    fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          if (init?.method === 'PUT') saved = resolve
          else
            resolve(new Response(JSON.stringify({ lang: 'it', chosen: true })))
        })
    )
    vi.stubGlobal('fetch', fetchMock)
    const first = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    pick(first.container.querySelector('select') as HTMLSelectElement, 'de')
    first.unmount()

    const { container } = renderDom(<ReaderLanguageChoice />)
    await act(async () => {})
    const select = container.querySelector('select') as HTMLSelectElement
    await act(async () => {
      saved(new Response('', { status: 500 }))
    })
    expect(select.value).toBe('it')
    expect(select.disabled).toBe(false)
  })
})
