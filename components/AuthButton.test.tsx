// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let session: { status: string; data: unknown } = {
  status: 'authenticated',
  data: { user: { name: 'A', email: 'a@example.org' } },
}
const order: string[] = []
vi.mock('next-auth/react', () => ({
  useSession: () => session,
  signIn: vi.fn(() => order.push('signIn')),
}))
vi.mock('@/src/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}))
let finish: () => void = () => {}
vi.mock('@/lib/push-client', () => ({
  removeThisDevice: () => new Promise<void>((r) => (finish = r)),
  refreshPushSubscription: async () => {},
}))

import AuthButton from './AuthButton'
import { renderDom } from '@/components/testing/renderDom'

/** The value, failing the test when it is missing. */
function present<T>(value: T | null | undefined): T {
  expect(value).toBeTruthy()
  return value as T
}

let submit: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200 }))
  )
  submit = vi.fn()
  HTMLFormElement.prototype.submit = submit as never
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('AuthButton sign-out', () => {
  it('still posts once after the menu closes during the wait', async () => {
    const { container } = renderDom(<AuthButton />)
    await act(async () => {})
    const trigger = present(
      container.querySelector<HTMLElement>('button[aria-haspopup]')
    )
    act(() =>
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    )
    act(() => trigger.focus())
    const form = present(container.querySelector('form'))
    const btn = present(form.querySelector('button'))
    act(() => btn.click())
    act(() => btn.click())
    // Menu closes (blur schedules close) while removal is pending.
    act(() => (trigger as HTMLElement).blur())
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200))
    })
    expect(container.querySelector('form')).toBeNull()
    expect(submit).not.toHaveBeenCalled()
    await act(async () => finish())
    expect(submit).toHaveBeenCalledTimes(1)
    const posted = submit.mock.instances[0] as HTMLFormElement
    expect(posted.getAttribute('action')).toBe('/api/auth/zitadel-signout')
    expect(posted.method.toLowerCase()).toBe('post')
    expect(posted.isConnected).toBe(true)
  })
})

describe('AuthButton sign-in', () => {
  // The new session's sign-in time, not the button, lets notifications be
  // restored (see refreshPushSubscription).
  it('only signs in', () => {
    const before = session
    session = { status: 'unauthenticated', data: null }
    order.length = 0
    try {
      const { container } = renderDom(<AuthButton />)
      const btn = present(container.querySelector('button'))
      act(() => btn.click())
      expect(order).toEqual(['signIn'])
    } finally {
      session = before
    }
  })
})

describe('AuthButton account button', () => {
  it('is named after the user even where the name is not shown', () => {
    const { container } = renderDom(<AuthButton />)
    const trigger = container.querySelector('button[aria-haspopup]')
    expect(trigger?.getAttribute('aria-label')).toBe('A')
  })
})

describe('AuthButton activity indicator', () => {
  it('shows the indicator when the user has activity to see', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/activity'
          ? new Response(
              JSON.stringify({ role: 'owner', userId: 2, items: [], jobs: [] }),
              { status: 200 }
            )
          : new Response('{}', { status: 200 })
      )
    )
    const { container } = renderDom(<AuthButton />)
    await act(async () => {})
    expect(
      container.querySelector('button[aria-label="Translations and jobs"]')
    ).toBeTruthy()
  })

  it('shows nothing for role none', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/activity'
          ? new Response(
              JSON.stringify({ role: 'none', userId: 2, items: [], jobs: [] }),
              { status: 200 }
            )
          : new Response('{}', { status: 200 })
      )
    )
    const { container } = renderDom(<AuthButton />)
    await act(async () => {})
    expect(
      container.querySelector('button[aria-label="Translations and jobs"]')
    ).toBeNull()
  })
})

describe('AuthButton bell', () => {
  const stub = (role: string, member: boolean) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/activity')
          return new Response(
            JSON.stringify({ role, userId: 2, items: [], jobs: [] }),
            { status: 200 }
          )
        if (url === '/api/review/me')
          return new Response(JSON.stringify({ member }), { status: 200 })
        return new Response(JSON.stringify({ unread: 0 }), { status: 200 })
      })
    )
  const bellOf = (c: HTMLElement) =>
    c.querySelector('button[aria-label="Notifications"]')

  it('shows the bell to a non-member who has notices', async () => {
    stub('owner', false)
    const { container } = renderDom(<AuthButton />)
    await act(async () => {})
    await act(async () => {})
    expect(bellOf(container)).toBeTruthy()
  })

  it('shows no bell to a non-member without notices', async () => {
    stub('none', false)
    const { container } = renderDom(<AuthButton />)
    await act(async () => {})
    await act(async () => {})
    expect(bellOf(container)).toBeNull()
  })

  it('shows the bell to a member without notices', async () => {
    stub('none', true)
    const { container } = renderDom(<AuthButton />)
    await act(async () => {})
    await act(async () => {})
    expect(bellOf(container)).toBeTruthy()
  })
})
