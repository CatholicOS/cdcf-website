// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NoticeItem } from './NoticeItem'
import { click, renderDom } from '@/components/testing/renderDom'
import type { Notification } from '@/lib/activity-api'

const failed = (over: Partial<Notification> = {}): Notification => ({
  id: 31,
  kind: 'translation_failed',
  postId: 10,
  data: {
    title: 'Liturgy and code',
    link: 'https://example.org/blog/liturgy-and-code',
    post_type: 'post',
    lang: 'de',
  },
  createdAt: '2026-12-18 09:00:00.000000',
  read: false,
  ...over,
})

let unmount = () => {}
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify({ unread: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
  )
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
})

function mount(node: React.ReactNode) {
  const r = renderDom(node)
  unmount = r.unmount
  return r.container
}

const now = new Date('2026-12-18T10:00:00Z')

describe('NoticeItem', () => {
  it('announces a new article and links to it', () => {
    const c = mount(
      <NoticeItem
        notice={failed({
          kind: 'new_article',
          data: { title: 'X', lang: 'en', link: 'https://example.org/blog/x' },
        })}
        now={now}
      />
    )
    expect(c.textContent).toContain('New article: "X"')
    expect(c.querySelector('a')?.getAttribute('href')).toBe(
      'https://example.org/blog/x'
    )
  })

  it.each([
    [
      'comment_waiting',
      'Rita',
      'Rita commented on "Liturgy". The comment waits for your approval.',
    ],
    ['comment_posted', 'Rita', 'Rita commented on your article "Liturgy"'],
    ['comment_reply', '', 'Someone answered your comment on "Liturgy"'],
    [
      'comment_approved',
      'Rita',
      'Your comment on "Liturgy" was approved and is now public',
    ],
  ])('tells of a comment (%s)', (kind, name, sentence) => {
    const link = 'https://example.org/blog/a#comment-5'
    const c = mount(
      <NoticeItem
        now={now}
        notice={failed({
          kind,
          data: { comment: 5, title: 'Liturgy', link, name },
        })}
      />
    )
    expect(c.textContent).toContain(sentence)
    expect(c.querySelector('a')?.getAttribute('href')).toBe(link)
  })

  it('says which language a translation failed into, by name', () => {
    const c = mount(<NoticeItem notice={failed()} now={now} />)
    expect(c.textContent).toContain(
      '"Liturgy and code" could not be translated into German'
    )
  })

  it('says an item is translated into every language', () => {
    const c = mount(
      <NoticeItem
        notice={failed({
          kind: 'translation_complete',
          data: {
            title: 'Open source for the Church',
            link: 'https://example.org/x',
            post_type: 'page',
            languages: ['it', 'es', 'fr', 'pt', 'de'],
          },
        })}
        now={now}
      />
    )
    expect(c.textContent).toContain(
      '"Open source for the Church" is now translated into all 5 languages'
    )
  })

  it('links to the item and marks itself read on click', async () => {
    const onRead = vi.fn()
    const c = mount(<NoticeItem notice={failed()} now={now} onRead={onRead} />)
    const a = c.querySelector('a')
    expect(a?.getAttribute('href')).toBe(
      'https://example.org/blog/liturgy-and-code'
    )
    // Navigation is not available in happy-dom; only the request matters.
    a?.addEventListener('click', (e) => e.preventDefault())
    await act(async () => click(a))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/notifications/read')
    expect(init.method).toBe('POST')
    expect(init.keepalive).toBe(true)
    expect(JSON.parse(String(init.body))).toEqual({ ids: [31] })
    expect(onRead).toHaveBeenCalledWith(0)
  })

  it('does not mark a read notice again', async () => {
    const c = mount(<NoticeItem notice={failed({ read: true })} now={now} />)
    const a = c.querySelector('a')
    a?.addEventListener('click', (e) => e.preventDefault())
    await act(async () => click(a))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('renders without a link when there is none, or it is not a web address', () => {
    for (const link of ['', 'javascript:alert(1)']) {
      const c = mount(
        <NoticeItem
          notice={failed({ data: { ...failed().data, link } })}
          now={now}
        />
      )
      expect(c.querySelector('a')).toBeNull()
      expect(c.textContent).toContain('could not be translated into German')
      unmount()
      unmount = () => {}
    }
  })

  it('shows itself read once marked, without a parent to tell', async () => {
    // The notices page renders link-less notices with no onRead.
    const c = mount(
      <NoticeItem
        notice={failed({ data: { ...failed().data, link: '' } })}
        now={now}
      />
    )
    expect(c.querySelector('.sr-only')).not.toBeNull()
    await act(async () => click(c.querySelector('button')))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(c.querySelector('.sr-only')).toBeNull()
    expect(c.querySelector('.rounded-full')).toBeNull()
  })

  it('stays unread when marking it fails', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }))
    const c = mount(
      <NoticeItem
        notice={failed({ data: { ...failed().data, link: '' } })}
        now={now}
      />
    )
    await act(async () => click(c.querySelector('button')))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(c.querySelector('.sr-only')?.textContent).toBe('Unread')
  })

  it('marks an unread notice for screen readers', () => {
    const c = mount(<NoticeItem notice={failed()} now={now} />)
    expect(c.querySelector('.sr-only')?.textContent).toBe('Unread')
  })
})
