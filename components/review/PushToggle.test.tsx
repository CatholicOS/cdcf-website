// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pushState = vi.fn()
const enablePush = vi.fn()
const disablePush = vi.fn()
const pushResumable = vi.fn()
vi.mock('@/lib/push-client', () => ({
  PUSH_CHANGED_EVENT: 'cdcf-push-changed',
  pushState: () => pushState(),
  pushResumable: (k?: string) => pushResumable(k),
  enablePush: (l: string) => enablePush(l),
  disablePush: () => disablePush(),
}))

import { PushToggle } from './PushToggle'
import { click, renderDom } from '@/components/testing/renderDom'

beforeEach(() => {
  pushState.mockReset()
  enablePush.mockReset()
  disablePush.mockReset()
  pushResumable.mockReset()
  pushResumable.mockResolvedValue(false)
})

// Every switch mounted by a test, unmounted after it: a switch left mounted
// would answer the next test's events.
const mounted: Array<{ unmount: () => void }> = []
afterEach(() => {
  for (const view of mounted.splice(0)) view.unmount()
})
const render = (node: Parameters<typeof renderDom>[0]) => {
  const view = renderDom(node)
  mounted.push(view)
  return view
}

async function mount() {
  const view = render(<PushToggle />)
  await act(async () => {})
  return view
}

describe('PushToggle', () => {
  it('renders nothing when disabled', async () => {
    pushState.mockResolvedValue('disabled')
    const { container } = await mount()
    expect(container.textContent).toBe('')
  })

  it('says that phone notifications are off when asked to explain', async () => {
    pushState.mockResolvedValue('disabled')
    const { container } = render(<PushToggle explainDisabled />)
    await act(async () => {})
    expect(container.textContent).toContain('not available on this site')
    expect(container.querySelector('[role="switch"]')).toBeNull()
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

  it('offers to turn them on again after signing out and in', async () => {
    pushState.mockResolvedValue('off')
    pushResumable.mockResolvedValue(true)
    enablePush.mockResolvedValue('on')
    const view = render(<PushToggle userKey="a@example.org" />)
    await act(async () => {})
    expect(pushResumable).toHaveBeenCalledWith('a@example.org')
    expect(view.container.textContent).toContain(
      'Turned off when you signed out. Tap to turn them on again.'
    )
    click(view.container.querySelector('[role="switch"]'))
    await act(async () => {})
    expect(view.container.textContent).not.toContain('Turned off')
  })

  it('says nothing more when they were never turned on here', async () => {
    pushState.mockResolvedValue('off')
    const { container } = await mount()
    expect(container.textContent).not.toContain('Turned off')
  })

  it('shows the hint again when turning them on fails', async () => {
    pushState.mockResolvedValue('off')
    pushResumable.mockResolvedValue(true)
    enablePush.mockResolvedValue('off')
    const view = render(<PushToggle userKey="a@example.org" />)
    await act(async () => {})
    click(view.container.querySelector('[role="switch"]'))
    await act(async () => {})
    expect(view.container.textContent).toContain(
      'Turned off when you signed out'
    )
  })

  it('follows a restoration made while it is open', async () => {
    pushState.mockResolvedValue('off')
    pushResumable.mockResolvedValue(true)
    const view = render(<PushToggle userKey="a@example.org" />)
    await act(async () => {})
    const sw = () => view.container.querySelector('[role="switch"]')
    expect(sw()?.getAttribute('aria-checked')).toBe('false')
    pushState.mockResolvedValue('on')
    pushResumable.mockResolvedValue(false)
    await act(async () => {
      window.dispatchEvent(new Event('cdcf-push-changed'))
    })
    expect(sw()?.getAttribute('aria-checked')).toBe('true')
    expect(view.container.textContent).not.toContain('Turned off')
  })

  it('ignores an older read that finishes after a newer one', async () => {
    let finishFirst: (s: string) => void = () => {}
    pushState.mockReturnValueOnce(new Promise((r) => (finishFirst = r)))
    pushState.mockResolvedValue('on')
    const view = render(<PushToggle userKey="a@example.org" />)
    await act(async () => {
      window.dispatchEvent(new Event('cdcf-push-changed'))
    })
    const sw = () => view.container.querySelector('[role="switch"]')
    expect(sw()?.getAttribute('aria-checked')).toBe('true')
    await act(async () => finishFirst('disabled'))
    expect(sw()?.getAttribute('aria-checked')).toBe('true')
  })

  it('ignores a read that finishes after a tap', async () => {
    let finishEvent: (s: string) => void = () => {}
    pushState.mockResolvedValueOnce('off')
    enablePush.mockResolvedValue('on')
    const view = render(<PushToggle userKey="a@example.org" />)
    await act(async () => {})
    pushState.mockReturnValueOnce(new Promise((r) => (finishEvent = r)))
    await act(async () => {
      window.dispatchEvent(new Event('cdcf-push-changed'))
    })
    const sw = () => view.container.querySelector('[role="switch"]')
    click(sw())
    await act(async () => {})
    await act(async () => finishEvent('off'))
    expect(sw()?.getAttribute('aria-checked')).toBe('true')
  })
})
