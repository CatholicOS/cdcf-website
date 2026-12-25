// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const refresh = vi.fn()
vi.mock('@/src/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }))

import { RemovableRow } from './RemovableRow'
import { click, renderDom } from '@/components/testing/renderDom'
import { INBOX_CHANGED_EVENT } from '@/lib/review-inbox'

let unmount = () => {}
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  refresh.mockReset()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
})

function mount() {
  const r = renderDom(
    <ul>
      <RemovableRow source="review" id={12}>
        First
      </RemovableRow>
      <RemovableRow source="notice" id={34}>
        Second
      </RemovableRow>
    </ul>
  )
  unmount = r.unmount
  return [...r.container.querySelectorAll<HTMLElement>('[data-remove]')]
}
const answer = (status: number) =>
  fetchMock.mockImplementation(
    async () => new Response(JSON.stringify({ unread: 0 }), { status })
  )
const press = (el: HTMLElement) =>
  act(async () => {
    el.focus()
    click(el)
  })

describe('RemovableRow', () => {
  it('names the notification it removes', () => {
    const [first] = mount()
    const name = (first.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id))
      .map((el) => el?.getAttribute('aria-label') ?? el?.textContent)
      .join(' ')
    expect(name).toBe('Remove First')
  })

  it('removes a review notification, refreshes and moves the focus on', async () => {
    answer(200)
    const changed = vi.fn()
    window.addEventListener(INBOX_CHANGED_EVENT, changed)
    const [first, second] = mount()
    await press(first)
    window.removeEventListener(INBOX_CHANGED_EVENT, changed)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/review/inbox/remove')
    expect(JSON.parse(init.body)).toEqual({ event_ids: [12] })
    expect(changed).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(second)
  })

  it('moves the focus to the title when the last row goes', async () => {
    answer(200)
    const r = renderDom(
      <main>
        <h1>{'Notifications'}</h1>
        <ul>
          <RemovableRow source="notice" id={34}>
            {'Only'}
          </RemovableRow>
        </ul>
      </main>
    )
    unmount = r.unmount
    const [only] = r.container.querySelectorAll<HTMLElement>('[data-remove]')
    await press(only)
    expect(document.activeElement).toBe(r.container.querySelector('h1'))
  })

  it('does not move the focus to a row that is already removed', async () => {
    answer(200)
    const [first, second] = mount()
    await press(first)
    expect(document.activeElement).toBe(second)
    // The page has not been read again: both rows are still there.
    await press(second)
    expect(document.activeElement).not.toBe(first)
  })

  it('removes a general notice', async () => {
    answer(200)
    await press(mount()[1])
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/notifications/remove')
    expect(JSON.parse(init.body)).toEqual({ ids: [34] })
  })

  it('stays, with a message, when the removal fails', async () => {
    answer(500)
    const [first] = mount()
    await press(first)
    expect(refresh).not.toHaveBeenCalled()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'could not be removed'
    )
    expect(first.getAttribute('aria-disabled')).toBe('false')
  })
})
