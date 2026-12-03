import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  SUBSTACK_URL,
  getSubstackPosts,
  mergeFeed,
  parseSubstackFeed,
  type SubstackPost,
} from './substack'
import type { WPPost } from './wordpress/types'

/** One RSS item, as Substack writes it. */
function item(over: Record<string, string> = {}): string {
  const f = {
    title: 'A Community, Not a Product',
    description: 'What the Foundation is building',
    link: `${SUBSTACK_URL}/p/a-community-not-a-product`,
    creator: 'Stephanie Quesnelle',
    pubDate: 'Tue, 01 Dec 2026 19:20:32 GMT',
    image: 'https://substackcdn.com/image/fetch/x.jpeg',
    ...over,
  }
  return `<item><title><![CDATA[${f.title}]]></title><description><![CDATA[${f.description}]]></description><link>${f.link}</link><dc:creator><![CDATA[${f.creator}]]></dc:creator><pubDate>${f.pubDate}</pubDate><enclosure url="${f.image}" length="0" type="image/jpeg"/><content:encoded><![CDATA[<p>Full text</p>]]></content:encoded></item>`
}

const feed = (...items: string[]) =>
  `<?xml version="1.0"?><rss><channel><title>CDCF</title>${items.join('')}</channel></rss>`

describe('parseSubstackFeed', () => {
  it('reads the fields a card needs', () => {
    expect(parseSubstackFeed(feed(item()))).toEqual([
      {
        title: 'A Community, Not a Product',
        excerpt: 'What the Foundation is building',
        url: `${SUBSTACK_URL}/p/a-community-not-a-product`,
        author: 'Stephanie Quesnelle',
        date: '2026-12-01T19:20:32.000Z',
        image: 'https://substackcdn.com/image/fetch/x.jpeg',
      },
    ])
  })

  it('decodes entities in plain (non-CDATA) text', () => {
    const xml = feed(item()).replace(
      '<title><![CDATA[A Community, Not a Product]]></title>',
      '<title>Faith &amp; Code</title>'
    )
    expect(parseSubstackFeed(xml)[0].title).toBe('Faith & Code')
  })

  it('skips an item that does not link to our publication', () => {
    expect(
      parseSubstackFeed(feed(item({ link: 'https://evil.example/p/x' })))
    ).toEqual([])
  })

  it('skips an item without a title or a valid date', () => {
    expect(parseSubstackFeed(feed(item({ title: '' })))).toEqual([])
    expect(parseSubstackFeed(feed(item({ pubDate: 'soon' })))).toEqual([])
  })

  it('drops an image not served by Substack', () => {
    const [post] = parseSubstackFeed(
      feed(item({ image: 'https://tracker.example/pixel.gif' }))
    )
    expect(post.image).toBeNull()
  })

  it('returns nothing for something that is not a feed', () => {
    expect(parseSubstackFeed('<html>Down for maintenance</html>')).toEqual([])
  })
})

describe('getSubstackPosts', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('fetches the feed with hourly revalidation', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(feed(item()), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const posts = await getSubstackPosts()
    expect(posts).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledWith(
      `${SUBSTACK_URL}/feed`,
      expect.objectContaining({ next: { revalidate: 3600 } })
    )
  })

  it('gives up on a stalled feed after eight seconds', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // Stand in for the deadline with a signal the test fires itself.
    const deadline = new AbortController()
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(deadline.signal)
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new Error('aborted'))
            )
          })
      )
    )
    const pending = getSubstackPosts()
    expect(timeout).toHaveBeenCalledWith(8000)
    deadline.abort()
    expect(await pending).toEqual([])
  })

  it('shows the blog without Substack when the feed fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect(await getSubstackPosts()).toEqual([])
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 503 }))
    )
    expect(await getSubstackPosts()).toEqual([])
  })
})

describe('mergeFeed', () => {
  const wp = (slug: string, date: string) => ({ slug, date }) as WPPost
  const ss = (url: string, date: string) => ({ url, date }) as SubstackPost

  it("orders WordPress posts by their UTC time, not the server's zone", () => {
    // Local time 23:00 on 1 Dec at UTC-5 is 04:00 UTC on 2 Dec: newer than
    // a Substack post at 01:00 UTC on 2 Dec, whatever zone the server runs in.
    const late = {
      slug: 'late',
      date: '2026-12-01T23:00:00',
      dateGmt: '2026-12-02T04:00:00',
    } as WPPost
    const merged = mergeFeed([late], [ss('s', '2026-12-02T01:00:00.000Z')], 2)
    expect(merged[0].kind).toBe('wp')
  })

  it('interleaves both sources, newest first, up to the limit', () => {
    const merged = mergeFeed(
      [wp('a', '2026-06-06T00:00:00'), wp('b', '2026-05-25T00:00:00')],
      [ss('s1', '2026-12-01T19:20:32.000Z'), ss('s2', '2026-05-30T00:00:00Z')],
      3
    )
    expect(
      merged.map((e) => (e.kind === 'wp' ? e.post.slug : e.post.url))
    ).toEqual(['s1', 'a', 's2'])
  })
})
