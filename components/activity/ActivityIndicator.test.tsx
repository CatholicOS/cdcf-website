// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActivitySnapshot } from '@/lib/activity'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

let state: {
  role: ActivitySnapshot['role'] | null
  snapshot: ActivitySnapshot | null
  live: boolean
  retry: (postId: number) => Promise<void>
}
vi.mock('@/lib/activity-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useActivity: () => state,
}))

import { ActivityIndicator } from './ActivityIndicator'
import { click, renderDom } from '@/components/testing/renderDom'

const snap = (
  status: 'completed' | 'processing' | 'failed'
): ActivitySnapshot => ({
  role: 'owner',
  userId: 2,
  generatedAt: 0,
  items: [
    {
      originalId: 10,
      postType: 'post',
      title: 'Liturgy and code',
      link: '/liturgy',
      roundStartedAt: 1,
      languages: [
        {
          lang: 'de',
          postId: 11,
          status,
          step: 1,
          steps: 2,
          stepAt: Math.floor(Date.now() / 1000),
          attempt: 3,
          error: '',
        },
      ],
    },
  ],
  jobs: [],
})

let unmount = () => {}
let rerender = () => {}
beforeEach(() => {
  localStorage.clear()
  state = {
    role: 'owner',
    snapshot: snap('completed'),
    live: true,
    retry: vi.fn(async () => {}),
  }
})
afterEach(() => unmount())

function mount() {
  const r = renderDom(<ActivityIndicator />)
  unmount = r.unmount
  rerender = () => r.rerender(<ActivityIndicator />)
  return r.container
}

const button = (c: HTMLElement) =>
  c.querySelector('button[aria-expanded]') as HTMLButtonElement
const dot = (c: HTMLElement) => c.querySelector('[data-activity-dot]')

describe('ActivityIndicator', () => {
  it('renders nothing for role none or before the role is known', () => {
    state.role = null
    let c = mount()
    expect(c.innerHTML).toBe('')
    unmount()
    state.role = 'none'
    c = mount()
    expect(c.innerHTML).toBe('')
  })

  it('is quiet when nothing runs', () => {
    const c = mount()
    expect(button(c)).toBeTruthy()
    expect(dot(c)).toBeNull()
  })

  it('pulses while something runs', () => {
    state.snapshot = snap('processing')
    const c = mount()
    expect(dot(c)?.getAttribute('data-activity-dot')).toBe('running')
    expect(dot(c)?.className).toContain('motion-safe:animate-pulse')
    expect(button(c).getAttribute('aria-label')).toBe(
      'Translations and jobs, 1 running'
    )
  })

  it('shows a red dot for a failure until the panel is opened', () => {
    state.snapshot = snap('failed')
    const c = mount()
    expect(dot(c)?.getAttribute('data-activity-dot')).toBe('failed')
    click(button(c))
    expect(c.querySelector('section')?.textContent).toContain(
      'Liturgy and code'
    )
    expect(dot(c)).toBeNull()
    // Seen survives a reload.
    unmount()
    const again = mount()
    expect(dot(again)).toBeNull()
  })

  it('closes on Escape and returns focus to the button', () => {
    const c = mount()
    click(button(c))
    expect(c.querySelector('section')).toBeTruthy()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(c.querySelector('section')).toBeNull()
    expect(document.activeElement).toBe(button(c))
  })

  it('closes on a click outside', () => {
    const c = mount()
    click(button(c))
    act(() => {
      document.body.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true })
      )
    })
    expect(c.querySelector('section')).toBeNull()
    rerender()
  })
})
