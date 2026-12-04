// @vitest-environment happy-dom
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const pushState = vi.fn()
const enablePush = vi.fn()
const disablePush = vi.fn()
vi.mock('@/lib/push-client', () => ({
  pushState: () => pushState(),
  enablePush: (l: string) => enablePush(l),
  disablePush: () => disablePush(),
}))

import { PushToggle } from './PushToggle'
import { click, renderDom } from '@/components/testing/renderDom'

beforeEach(() => {
  pushState.mockReset()
  enablePush.mockReset()
  disablePush.mockReset()
})

async function mount() {
  const view = renderDom(<PushToggle />)
  await act(async () => {})
  return view
}

describe('PushToggle', () => {
  it('renders nothing when disabled', async () => {
    pushState.mockResolvedValue('disabled')
    const { container } = await mount()
    expect(container.textContent).toBe('')
  })

  it('shows the hint when unsupported', async () => {
    pushState.mockResolvedValue('unsupported')
    const { container } = await mount()
    expect(container.textContent).toContain('add the site to the Home Screen')
    expect(container.querySelector('[role="switch"]')).toBeNull()
  })

  it('shows the denied hint', async () => {
    pushState.mockResolvedValue('denied')
    const { container } = await mount()
    expect(container.textContent).toContain('Blocked in this browser')
  })

  it('turns on and off through the switch', async () => {
    pushState.mockResolvedValue('off')
    enablePush.mockResolvedValue('on')
    disablePush.mockResolvedValue('off')
    const { container } = await mount()
    const sw = () => container.querySelector('[role="switch"]')
    expect(sw()?.getAttribute('aria-checked')).toBe('false')
    expect(container.textContent).toContain('Phone notifications')
    click(sw())
    await act(async () => {})
    expect(enablePush).toHaveBeenCalledWith('en')
    expect(sw()?.getAttribute('aria-checked')).toBe('true')
    click(sw())
    await act(async () => {})
    expect(disablePush).toHaveBeenCalled()
    expect(sw()?.getAttribute('aria-checked')).toBe('false')
  })
})
