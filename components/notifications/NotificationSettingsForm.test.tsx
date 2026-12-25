// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-auth/react', () => ({ signIn: vi.fn() }))
vi.mock('@/components/review/PushToggle', () => ({
  PushToggle: () => <div data-testid="push-toggle" />,
}))

import { NotificationSettingsForm } from './NotificationSettingsForm'
import {
  buttonByText,
  byLabel,
  click,
  renderDom,
} from '@/components/testing/renderDom'
import type { NotificationSettings } from '@/lib/notification-settings'

const initial: NotificationSettings = {
  decisions: { push: true, email: true },
  articles: { push: true, email: false },
}
let fetchMock: ReturnType<typeof vi.fn>
let unmount = () => {}
beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
})

function mount() {
  const r = renderDom(<NotificationSettingsForm initial={initial} />)
  unmount = r.unmount
  return r.container
}
const box = (c: HTMLElement, label: string) =>
  byLabel(c, label) as HTMLInputElement
const answer = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }))
const save = async (c: HTMLElement) => {
  await act(async () => {
    click(buttonByText(c, 'Save'))
  })
}

describe('NotificationSettingsForm', () => {
  it('shows only the kinds it is given, with their choices', () => {
    const c = mount()
    expect(c.querySelectorAll('input[type="checkbox"]')).toHaveLength(4)
    expect(box(c, 'New articles: Phone').checked).toBe(true)
    expect(box(c, 'New articles: Email').checked).toBe(false)
    expect(c.querySelector('[data-testid="push-toggle"]')).toBeTruthy()
  })

  it('saves only what was changed and shows what is stored', async () => {
    const stored = {
      // Turned off meanwhile in another tab.
      decisions: { push: true, email: false },
      articles: { push: true, email: true },
    }
    answer(200, { settings: stored })
    const c = mount()
    click(box(c, 'New articles: Email'))
    await save(c)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/me/notification-settings')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({
      settings: { articles: { email: true } },
    })
    expect(box(c, 'Submissions and decisions: Email').checked).toBe(false)
    expect(c.querySelector('[role="status"]')?.textContent).toBe('Saved.')
    click(box(c, 'New articles: Phone'))
    expect(c.querySelector('[role="status"]')?.textContent).toBe('')
  })

  it('has nothing to save until a choice is changed', async () => {
    const c = mount()
    const button = buttonByText(c, 'Save') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    click(box(c, 'New articles: Email'))
    expect(button.disabled).toBe(false)
    click(box(c, 'New articles: Email'))
    expect(button.disabled).toBe(true)
  })

  it('keeps the choices and says so when the save fails', async () => {
    answer(500, { error: 'settings_not_saved' })
    const c = mount()
    click(box(c, 'Submissions and decisions: Email'))
    await save(c)
    expect(box(c, 'Submissions and decisions: Email').checked).toBe(false)
    expect(c.querySelector('[role="status"]')?.textContent).toContain(
      'could not be saved'
    )
  })

  it('can take back a choice whose save failed but may be stored', async () => {
    answer(500, { error: 'settings_not_saved' })
    const c = mount()
    click(box(c, 'New articles: Email'))
    await save(c)
    click(box(c, 'New articles: Email'))
    answer(200, { settings: initial })
    await save(c)
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      settings: { articles: { email: false } },
    })
    expect(
      (buttonByText(c, 'Save') as HTMLButtonElement | undefined)?.disabled
    ).toBe(true)
  })

  it('says so when a kind the user no longer receives was not saved', async () => {
    answer(200, { settings: { articles: initial.articles } })
    const c = mount()
    click(box(c, 'Submissions and decisions: Email'))
    await save(c)
    expect(box(c, 'Submissions and decisions: Email')).toBeNull()
    expect(c.querySelector('[role="status"]')?.textContent).toContain(
      'no longer apply to you'
    )
  })

  it('offers to sign in again when the session has expired', async () => {
    answer(401, { error: 'unauthorized' })
    const c = mount()
    click(box(c, 'New articles: Email'))
    await save(c)
    expect(buttonByText(c, 'Sign in')).toBeTruthy()
  })
})
