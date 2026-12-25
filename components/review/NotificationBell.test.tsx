// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const push = vi.fn()
let pathname = '/review'
vi.mock('@/src/i18n/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => pathname,
  Link: ({
    href,
    children,
    onClick,
    className,
  }: {
    href: string
    children: React.ReactNode
    onClick?: () => void
    className?: string
  }) => (
    <a href={href} onClick={onClick} className={className}>
      {children}
    </a>
  ),
}))

const refreshPush = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {})
vi.mock('@/lib/push-client', async (original) => ({
  ...(await original<typeof import('@/lib/push-client')>()),
  refreshPushSubscription: (...args: unknown[]) => refreshPush(...args),
}))
vi.mock('./PushToggle', () => ({
  PushToggle: () => <div data-testid="push-toggle" />,
}))

import { BELL_POLL_MS, NotificationBell } from './NotificationBell'
import { INBOX_CHANGED_EVENT } from '@/lib/review-inbox'
import { NOTICE_EVENT } from '@/lib/activity-client'
import type { Notification } from '@/lib/activity-api'
import { buttonByText, click, renderDom } from '@/components/testing/renderDom'
import type { InboxItem } from '@/lib/review-types'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const item = (over: Partial<InboxItem> = {}): InboxItem => ({
  event_id: 12,
  type: 'reply_posted',
  kind: 'submission',
  project: { id: 40, title: 'Liturgy Helper' },
  actor: { id: 8, name: 'Fr. A' },
  entry_id: 5,
  data: {},
  created_at: '2026-10-16 09:00:00.000000',
  read: false,
  to_you: true,
  ...over,
})

let unmount = () => {}
let rerender = () => {}
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  push.mockReset()
  pathname = '/review'
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function mount() {
  const r = renderDom(<NotificationBell />)
  unmount = r.unmount
  rerender = () => r.rerender(<NotificationBell />)
  await flush()
  return r.container
}

/** The latest fetch call's [url, init]; fails the test when there is none. */
function lastCall(): [string, RequestInit & { body: string }] {
  const call = fetchMock.mock.calls.at(-1)
  expect(call).toBeDefined()
  return call as [string, RequestInit & { body: string }]
}

const panelOf = (c: HTMLElement) =>
  document.getElementById(bell(c).getAttribute('aria-controls') ?? '')

const bell = (c: HTMLElement) =>
  c.querySelector('button[aria-expanded]') as HTMLButtonElement

// The item button also holds the age, so match the sentence by substring.
const itemButton = (c: HTMLElement, sentence: string) =>
  [...c.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(sentence)
  )

describe('NotificationBell', () => {
  it('shows the unread count from the count route', async () => {
    fetchMock.mockResolvedValue(json({ unread: 3 }))
    const c = await mount()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/review/inbox/count',
      expect.anything()
    )
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 3 unread')
    expect(c.textContent).toContain('3')
  })

  it('keeps the last count when the count route fails', async () => {
    vi.useFakeTimers()
    fetchMock.mockResolvedValueOnce(json({ unread: 2 }))
    fetchMock.mockResolvedValueOnce(json({ error: 'unauthorized' }, 401))
    const c = await mount()
    await act(async () => {
      vi.advanceTimersByTime(BELL_POLL_MS)
    })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 2 unread')
  })

  it('opens the latest items and follows one, marking it read', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [item()], page: 1, has_more: false, unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    expect(c.textContent).toContain(
      'Fr. A replied to your review · Liturgy Helper'
    )

    // The read answer's count is not used: the count is asked again.
    fetchMock.mockResolvedValueOnce(json({ unread: 7 }))
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    await act(async () =>
      click(itemButton(c, 'Fr. A replied to your review · Liturgy Helper'))
    )
    await flush()
    const [url, init] = fetchMock.mock.calls.at(-2) as [
      string,
      RequestInit & { body: string },
    ]
    expect(url).toBe('/api/review/inbox/read')
    expect(JSON.parse(init.body)).toEqual({ event_ids: [12] })
    expect(lastCall()[0]).toBe('/api/review/inbox/count')
    expect(push).toHaveBeenCalledWith('/review/40#entry-5')
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('marks all read', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [item()], page: 1, has_more: false, unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    // The open list is read again; WordPress now has the item read.
    fetchMock.mockResolvedValueOnce(
      json({
        items: [item({ read: true })],
        page: 1,
        has_more: false,
        unread: 0,
      })
    )
    // And the count, asked for on its own.
    fetchMock.mockResolvedValue(json({ unread: 0 }))
    await act(async () => click(buttonByText(c, 'Mark all read')))
    await flush()
    const [, init] = fetchMock.mock.calls.find(
      ([u]) => u === '/api/review/inbox/read'
    ) as [string, RequestInit & { body: string }]
    expect(JSON.parse(init.body)).toEqual({ all: true })
    expect(urls().slice(-2)).toEqual([
      '/api/review/inbox',
      '/api/review/inbox/count',
    ])
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
    expect(c.querySelectorAll('li .sr-only')).toHaveLength(0)
  })

  it('reads the list again when Mark all read overlaps it', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    let resolveList!: (r: Response) => void
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((r) => (resolveList = r))
    )
    await act(async () => click(bell(c)))
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    // The list read again after the marking: one item is new since.
    fetchMock.mockResolvedValueOnce(
      json({
        items: [item({ event_id: 13 }), item({ read: true })],
        page: 1,
        has_more: false,
        unread: 1,
      })
    )
    // The count, asked for on its own after the marking.
    fetchMock.mockResolvedValue(json({ unread: 1 }))
    await act(async () => click(buttonByText(c, 'Mark all read')))
    await flush()
    const lists = fetchMock.mock.calls.filter(
      ([url]) => url === '/api/review/inbox'
    )
    expect(lists).toHaveLength(2)
    expect(c.querySelectorAll('li .sr-only')).toHaveLength(1)
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 1 unread')
    // The first list, read before the marking, answers last: ignored.
    await act(async () => {
      resolveList(
        json({ items: [item()], page: 1, has_more: false, unread: 5 })
      )
    })
    await flush()
    expect(c.querySelectorAll('li .sr-only')).toHaveLength(1)
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 1 unread')
  })

  it('keeps the newer count when an older count request answers last', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    let resolveOld!: (r: Response) => void
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((r) => (resolveOld = r))
    )
    pathname = '/review/40'
    await act(async () => rerender())
    fetchMock.mockResolvedValueOnce(json({ unread: 4 }))
    await act(async () => {
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT))
    })
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 4 unread')
    await act(async () => resolveOld(json({ unread: 2 })))
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 4 unread')
  })

  it('reads again a list opened while Mark all read was pending', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [item()], page: 1, has_more: false, unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    let markDone!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (markDone = r)))
    await act(async () => click(buttonByText(c, 'Mark all read')))
    // Closed and opened again before WordPress answered the marking.
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    fetchMock.mockResolvedValueOnce(
      json({ items: [item()], page: 1, has_more: false, unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    fetchMock.mockResolvedValueOnce(
      json({
        items: [item({ read: true })],
        page: 1,
        has_more: false,
        unread: 0,
      })
    )
    fetchMock.mockResolvedValue(json({ unread: 0 }))
    await act(async () => markDone(json({ unread: 0 })))
    await flush()
    expect(
      fetchMock.mock.calls.filter(([u]) => u === '/api/review/inbox')
    ).toHaveLength(3)
    expect(c.querySelectorAll('li .sr-only')).toHaveLength(0)
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('updates the badge after Mark all read even if the panel closes first', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [item()], page: 1, has_more: false, unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    // The re-read list never answers before the panel is closed.
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/review/inbox'
        ? new Promise<Response>(() => {})
        : json({ unread: 0 })
    )
    await act(async () => click(buttonByText(c, 'Mark all read')))
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    await flush()
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('/api/review/inbox/count')
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('says so when the list cannot load', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(json({ error: 'x' }, 500))
    await act(async () => click(bell(c)))
    await flush()
    expect(c.textContent).toContain('Could not load notifications.')
  })

  it('closes on Escape and returns focus to the bell', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [], page: 1, has_more: false, unread: 0 })
    )
    await act(async () => click(bell(c)))
    await flush()
    expect(bell(c).getAttribute('aria-expanded')).toBe('true')
    expect(panelOf(c)).toBeTruthy()
    expect(bell(c).hasAttribute('aria-haspopup')).toBe(false)
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(bell(c).getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(bell(c))
  })

  it('gives unread items a screen-reader cue', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({
        items: [item(), item({ event_id: 13, read: true })],
        page: 1,
        has_more: false,
        unread: 1,
      })
    )
    await act(async () => click(bell(c)))
    await flush()
    const markers = c.querySelectorAll('li .sr-only')
    expect(markers).toHaveLength(1)
    expect(markers[0].textContent).toBe('Unread')
  })

  it('drops a list response that arrives after the panel closed', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    const c = await mount()
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)))
    await act(async () => click(bell(c)))
    await act(async () => click(bell(c)))
    await act(async () => {
      resolve(json({ items: [item()], page: 1, has_more: false, unread: 5 }))
    })
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('treats a 200 non-JSON body as a failure without throwing', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }))
    const c = await mount()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }))
    await act(async () => click(bell(c)))
    await flush()
    expect(c.textContent).toContain('Could not load notifications.')
  })

  it('navigates without waiting for the mark-read request', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [item()], page: 1, has_more: false, unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    fetchMock.mockReturnValueOnce(new Promise(() => {}))
    await act(async () =>
      click(itemButton(c, 'Fr. A replied to your review · Liturgy Helper'))
    )
    expect(push).toHaveBeenCalledWith('/review/40#entry-5')
  })

  it('does not poll while the tab is hidden', async () => {
    vi.useFakeTimers()
    fetchMock.mockResolvedValue(json({ unread: 0 }))
    await mount()
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(BELL_POLL_MS * 3)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
  })

  it('names the panel it controls only while it is open', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    const c = await mount()
    expect(bell(c).hasAttribute('aria-controls')).toBe(false)
    fetchMock.mockResolvedValueOnce(
      json({ items: [], page: 1, has_more: false, unread: 0 })
    )
    await act(async () => click(bell(c)))
    await flush()
    expect(panelOf(c)).toBeTruthy()
  })

  it('moves focus into the panel when it opens', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [], page: 1, has_more: false, unread: 0 })
    )
    await act(async () => click(bell(c)))
    await flush()
    expect(document.activeElement).toBe(panelOf(c))
  })

  it('closes when focus leaves the bell and its panel', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    const c = await mount()
    const outside = document.createElement('button')
    document.body.append(outside)
    fetchMock.mockResolvedValueOnce(
      json({ items: [], page: 1, has_more: false, unread: 0 })
    )
    await act(async () => click(bell(c)))
    await flush()
    await act(async () => outside.focus())
    expect(bell(c).getAttribute('aria-expanded')).toBe('false')
    outside.remove()
  })

  it('drops a list response that arrives after an outside click closed the panel', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    const c = await mount()
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)))
    await act(async () => click(bell(c)))
    await act(async () => {
      document.body.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true })
      )
    })
    expect(bell(c).getAttribute('aria-expanded')).toBe('false')
    await act(async () => {
      resolve(json({ items: [item()], page: 1, has_more: false, unread: 5 }))
    })
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('refreshes the count when the page changes', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 3 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    pathname = '/review/40'
    await act(async () => rerender())
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('reads an open list again when the inbox reports a change', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    const page = { page: 1, has_more: false }
    fetchMock.mockResolvedValueOnce(
      json({ ...page, items: [item()], unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    expect(c.textContent).toContain('Liturgy Helper')
    fetchMock
      .mockResolvedValueOnce(json({ ...page, items: [], unread: 0 }))
      .mockResolvedValueOnce(json({ unread: 0 }))
    await act(async () => {
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT))
    })
    await flush()
    expect(c.textContent).not.toContain('Liturgy Helper')
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('counts again after a change even if the bell closes before its list', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 1 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(
      json({ items: [item()], page: 1, has_more: false, unread: 1 })
    )
    await act(async () => click(bell(c)))
    await flush()
    fetchMock
      .mockReturnValueOnce(new Promise<Response>(() => {}))
      .mockResolvedValueOnce(json({ unread: 0 }))
    await act(async () => {
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT))
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('refreshes the count when the inbox reports a change', async () => {
    fetchMock.mockResolvedValueOnce(json({ unread: 3 }))
    const c = await mount()
    fetchMock.mockResolvedValueOnce(json({ unread: 0 }))
    await act(async () => {
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT))
    })
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })
})

const notice = (over: Partial<Notification> = {}): Notification => ({
  id: 31,
  kind: 'translation_failed',
  postId: 10,
  data: {
    title: 'Liturgy and code',
    link: 'https://example.org/blog/liturgy-and-code',
    post_type: 'post',
    lang: 'de',
  },
  createdAt: '2026-10-16 10:00:00.000000',
  read: false,
  ...over,
})

/** Answers by route; every call is recorded in fetchMock. */
function routes(table: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url: string) => {
    const path = url.split('?')[0]
    return path in table ? json(table[path]) : json({ error: 'x' }, 500)
  })
}

const urls = () => fetchMock.mock.calls.map(([u]) => String(u))

async function mountWith(props: { review?: boolean; notices?: boolean }) {
  const r = renderDom(
    <NotificationBell review={props.review} notices={props.notices} />
  )
  unmount = r.unmount
  await flush()
  return r.container
}

describe('NotificationBell with general notices', () => {
  it('keeps this device subscribed and offers the phone switch to a reader who is not a review member', async () => {
    refreshPush.mockClear()
    routes({ '/api/notifications/count': { unread: 0 } })
    const c = await mountWith({ review: false, notices: true })
    expect(refreshPush).toHaveBeenCalled()
    await act(async () => click(bell(c)))
    await flush()
    expect(c.querySelector('[data-testid="push-toggle"]')).toBeTruthy()
  })

  it('counts only notices for a user who is not a review member', async () => {
    routes({ '/api/notifications/count': { unread: 2 } })
    const c = await mountWith({ review: false, notices: true })
    expect(urls()).toEqual(['/api/notifications/count'])
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 2 unread')
  })

  it('sums review and notice counts for a member with notices', async () => {
    routes({
      '/api/review/inbox/count': { unread: 3 },
      '/api/notifications/count': { unread: 2 },
    })
    const c = await mountWith({ review: true, notices: true })
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 5 unread')
  })

  it('leaves a member without notices on the review routes alone', async () => {
    routes({ '/api/review/inbox/count': { unread: 1 } })
    await mountWith({})
    expect(urls()).toEqual(['/api/review/inbox/count'])
  })

  it('lists both kinds newest first and leads to the notices page', async () => {
    routes({
      '/api/review/inbox/count': { unread: 1 },
      '/api/notifications/count': { unread: 1 },
      '/api/review/inbox': {
        items: [item()],
        page: 1,
        has_more: false,
        unread: 1,
      },
      '/api/notifications': {
        items: [notice()],
        unread: 1,
        hasMore: false,
      },
    })
    const c = await mountWith({ review: true, notices: true })
    await act(async () => click(bell(c)))
    await flush()
    const rows = [...c.querySelectorAll('li')].map((li) => li.textContent)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain(
      '"Liturgy and code" could not be translated into German'
    )
    expect(rows[1]).toContain('Fr. A replied to your review · Liturgy Helper')
    expect(c.querySelector('a[href="/notifications"]')).toBeTruthy()
  })

  it('keeps the rows of a list that cannot be read again', async () => {
    const table: Record<string, unknown> = {
      '/api/review/inbox/count': { unread: 1 },
      '/api/notifications/count': { unread: 1 },
      '/api/review/inbox': {
        items: [item()],
        page: 1,
        has_more: false,
        unread: 1,
      },
      '/api/notifications': { items: [notice()], unread: 1, hasMore: false },
    }
    routes(table)
    const c = await mountWith({ review: true, notices: true })
    await act(async () => click(bell(c)))
    await flush()
    delete table['/api/review/inbox']
    table['/api/notifications'] = { items: [], unread: 0, hasMore: false }
    await act(async () => {
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT))
    })
    await flush()
    const rows = [...c.querySelectorAll('li')].map((li) => li.textContent)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain('Liturgy Helper')
  })

  it('marks a notice read when it is followed', async () => {
    const table: Record<string, unknown> = {
      '/api/notifications/count': { unread: 1 },
      '/api/notifications': { items: [notice()], unread: 1, hasMore: false },
      '/api/notifications/read': { unread: 0 },
    }
    routes(table)
    const c = await mountWith({ review: false, notices: true })
    await act(async () => click(bell(c)))
    await flush()
    const a = c.querySelector(
      'a[href="https://example.org/blog/liturgy-and-code"]'
    )
    a?.addEventListener('click', (e) => e.preventDefault())
    table['/api/notifications/count'] = { unread: 0 }
    await act(async () => click(a))
    await flush()
    const read = fetchMock.mock.calls.find(
      ([u]) => u === '/api/notifications/read'
    ) as [string, RequestInit & { body: string }]
    expect(JSON.parse(read[1].body)).toEqual({ ids: [31] })
    expect(lastCall()[0]).toBe('/api/notifications/count')
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('takes the count from the count route, not from a read answer', async () => {
    const table: Record<string, unknown> = {
      '/api/notifications/count': { unread: 1 },
      '/api/notifications': { items: [notice()], unread: 1, hasMore: false },
      // Answered late: another notice has arrived since.
      '/api/notifications/read': { unread: 0 },
    }
    routes(table)
    const c = await mountWith({ review: false, notices: true })
    await act(async () => click(bell(c)))
    await flush()
    const a = c.querySelector(
      'a[href="https://example.org/blog/liturgy-and-code"]'
    )
    a?.addEventListener('click', (e) => e.preventDefault())
    await act(async () => click(a))
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 1 unread')
  })

  it('marks both kinds read', async () => {
    const table: Record<string, unknown> = {
      '/api/review/inbox/count': { unread: 1 },
      '/api/notifications/count': { unread: 1 },
      '/api/review/inbox': {
        items: [item()],
        page: 1,
        has_more: false,
        unread: 1,
      },
      '/api/notifications': { items: [notice()], unread: 1, hasMore: false },
      '/api/review/inbox/read': { unread: 0 },
      '/api/notifications/read': { unread: 0 },
    }
    routes(table)
    const c = await mountWith({ review: true, notices: true })
    await act(async () => click(bell(c)))
    await flush()
    // What WordPress answers once both are marked read.
    table['/api/review/inbox/count'] = { unread: 0 }
    table['/api/notifications/count'] = { unread: 0 }
    table['/api/review/inbox'] = {
      items: [item({ read: true })],
      page: 1,
      has_more: false,
      unread: 0,
    }
    table['/api/notifications'] = {
      items: [notice({ read: true })],
      unread: 0,
      hasMore: false,
    }
    await act(async () => click(buttonByText(c, 'Mark all read')))
    await flush()
    const posts = fetchMock.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === 'POST'
    )
    expect(posts.map(([u]) => u).sort()).toEqual([
      '/api/notifications/read',
      '/api/review/inbox/read',
    ])
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications')
  })

  it('refreshes the count when a notice arrives on the stream', async () => {
    routes({ '/api/notifications/count': { unread: 0 } })
    const c = await mountWith({ review: false, notices: true })
    routes({ '/api/notifications/count': { unread: 1 } })
    await act(async () => {
      window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: {} }))
    })
    await flush()
    expect(bell(c).getAttribute('aria-label')).toBe('Notifications, 1 unread')
  })
})

describe('NotificationBell push refresh', () => {
  it("passes the session's sign-in time with the member", async () => {
    fetchMock.mockImplementation(async () => new Response('{}'))
    refreshPush.mockClear()
    const r = renderDom(
      <NotificationBell userKey="a@example.org" signedInAt={123} />
    )
    unmount = r.unmount
    await flush()
    expect(refreshPush).toHaveBeenCalledWith('en', 'a@example.org', 123)
  })
})
