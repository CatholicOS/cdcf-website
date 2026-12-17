import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  SUBSTACK_URL,
  getSubstackContents,
  getSubstackPosts,
  parseSubstackArchive,
  parseSubstackFeed,
  type SubstackPost,
} from './substack'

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
        authors: [{ name: 'Stephanie Quesnelle', handle: null }],
        date: '2026-12-01T19:20:32.000Z',
        image: 'https://substackcdn.com/image/fetch/x.jpeg',
        section: null,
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

  it('keeps a stock photo picked in the Substack editor', () => {
    const image = 'https://images.unsplash.com/photo-1?w=1080'
    expect(parseSubstackFeed(feed(item({ image })))[0].image).toBe(image)
  })

  it('returns nothing for something that is not a feed', () => {
    expect(parseSubstackFeed('<html>Down for maintenance</html>')).toEqual([])
  })
})

const postUrl = `${SUBSTACK_URL}/p/a-community-not-a-product`

/** One archive post, as Substack's API returns it. */
const archivePost = (over: Record<string, unknown> = {}) => ({
  title: 'A Community, Not a Product',
  subtitle: ' What the Foundation is building ',
  canonical_url: postUrl,
  post_date: '2026-12-01T19:20:32.154Z',
  cover_image: 'https://substackcdn.com/image/fetch/x.jpeg',
  section_name: 'Foundation Updates',
  publishedBylines: [
    { name: 'Stephanie Quesnelle', handle: 'CreatedNotCoded' },
  ],
  ...over,
})

describe('parseSubstackArchive', () => {
  const parseOne = (over: Record<string, unknown>) =>
    parseSubstackArchive({ posts: [archivePost(over)] }).posts[0]

  it('reads the fields a card needs', () => {
    const page = parseSubstackArchive({
      posts: [archivePost()],
      nextCursor: 'abc==',
    })
    expect(page).toEqual({
      posts: [
        {
          title: 'A Community, Not a Product',
          excerpt: 'What the Foundation is building',
          url: postUrl,
          authors: [{ name: 'Stephanie Quesnelle', handle: 'creatednotcoded' }],
          date: '2026-12-01T19:20:32.154Z',
          image: 'https://substackcdn.com/image/fetch/x.jpeg',
          section: 'Foundation Updates',
          tags: [],
        },
      ],
      nextCursor: 'abc==',
    })
  })

  it('names every author, with the handle when there is one', () => {
    expect(
      parseOne({
        publishedBylines: [{ name: 'Ann', handle: 'Ann1' }, { name: 'Ben' }],
      }).authors
    ).toEqual([
      { name: 'Ann', handle: 'ann1' },
      { name: 'Ben', handle: null },
    ])
    expect(parseOne({ publishedBylines: [] }).authors).toEqual([])
    expect(parseOne({ publishedBylines: undefined }).authors).toEqual([])
  })

  it('reads the tags readers may see', () => {
    const tag = (over: Record<string, unknown>) => ({
      name: 'CDCF',
      slug: 'CDCF',
      hidden: false,
      ...over,
    })
    const postTags = [
      tag({}),
      tag({ name: 'Building', slug: 'building' }),
      tag({ slug: 'secret', hidden: true }),
      tag({ slug: null }),
      tag({ name: ' ' }),
    ]
    expect(parseOne({ postTags }).tags).toEqual([
      { slug: 'cdcf', name: 'CDCF' },
      { slug: 'building', name: 'Building' },
    ])
    expect(parseOne({ postTags: null }).tags).toEqual([])
  })

  it('falls back to the description for the excerpt', () => {
    expect(parseOne({ subtitle: null, description: 'D' }).excerpt).toBe('D')
    expect(parseOne({ subtitle: null }).excerpt).toBe('')
  })

  it('treats a blank section as none', () => {
    expect(parseOne({ section_name: '  ' }).section).toBeNull()
  })

  it('drops an image from an unknown host', () => {
    expect(
      parseOne({ cover_image: 'https://tracker.example/p.gif' }).image
    ).toBeNull()
  })

  it('keeps a stock photo picked in the Substack editor', () => {
    const cover_image = 'https://images.unsplash.com/photo-1?w=1080'
    expect(parseOne({ cover_image }).image).toBe(cover_image)
  })

  it('skips posts that cannot be shown', () => {
    const page = parseSubstackArchive({
      posts: [
        archivePost({ title: undefined }),
        archivePost({ post_date: 'soon' }),
        archivePost({ canonical_url: 'https://evil.example/p/x' }),
        archivePost({ canonical_url: 42 }),
        null,
        'nonsense',
      ],
      nextCursor: null,
    })
    expect(page).toEqual({ posts: [], nextCursor: null })
  })

  it('accepts a bare array of posts', () => {
    const page = parseSubstackArchive([archivePost()])
    expect(page.posts).toHaveLength(1)
    expect(page.nextCursor).toBeNull()
  })

  it('returns an empty page for anything that is not an archive', () => {
    for (const json of [null, 'x', 7, {}, { posts: 'x' }]) {
      expect(parseSubstackArchive(json)).toEqual({
        posts: [],
        nextCursor: null,
      })
    }
  })
})

/** A fetch stub answering the feed and the archive by URL. */
function substackFetch(
  archive: (url: URL) => Response | Promise<Response>,
  feedResponse: () => Response = () =>
    new Response(feed(item()), { status: 200 })
) {
  return vi.fn(async (input: string) => {
    const url = new URL(input)
    return url.pathname === '/feed' ? feedResponse() : archive(url)
  })
}

const archiveJson = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 })

describe('getSubstackPosts', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('fetches the feed and the archive with hourly revalidation', async () => {
    const fetchMock = substackFetch(() =>
      archiveJson({ posts: [], nextCursor: null })
    )
    vi.stubGlobal('fetch', fetchMock)
    const posts = await getSubstackPosts()
    expect(posts).toHaveLength(1)
    const init = expect.objectContaining({
      next: { revalidate: 3600 },
      headers: { 'User-Agent': expect.any(String) },
    })
    expect(fetchMock).toHaveBeenCalledWith(`${SUBSTACK_URL}/feed`, init)
    expect(fetchMock).toHaveBeenCalledWith(
      `${SUBSTACK_URL}/api/v1/archive?sort=new&limit=25`,
      init
    )
  })

  it('lists posts the RSS feed no longer carries', async () => {
    const firstPost = `${SUBSTACK_URL}/p/first-post`
    vi.stubGlobal(
      'fetch',
      substackFetch(() =>
        archiveJson({
          posts: [archivePost(), archivePost({ canonical_url: firstPost })],
          nextCursor: null,
        })
      )
    )
    const posts = await getSubstackPosts()
    expect(posts.map((p) => p.url)).toEqual([postUrl, firstPost])
    expect(posts[0].section).toBe('Foundation Updates')
  })

  it('follows the cursor, up to a cap', async () => {
    const archive = vi.fn((url: URL) => {
      const page = Number(url.searchParams.get('cursor') ?? 0)
      return archiveJson({
        posts: [archivePost({ canonical_url: `${SUBSTACK_URL}/p/${page}` })],
        // Never says it is done: the cap must stop it.
        nextCursor: String(page + 1),
      })
    })
    vi.stubGlobal('fetch', substackFetch(archive))
    expect(await getSubstackPosts()).toHaveLength(20)
    expect(archive).toHaveBeenCalledTimes(20)
  })

  it('lists a post once when two archive pages repeat it', async () => {
    vi.stubGlobal(
      'fetch',
      substackFetch((url) =>
        archiveJson({
          posts: [archivePost()],
          nextCursor: url.searchParams.has('cursor') ? null : 'next',
        })
      )
    )
    expect(await getSubstackPosts()).toHaveLength(1)
  })

  it('keeps earlier archive pages when a later one fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      substackFetch(
        (url) =>
          url.searchParams.has('cursor')
            ? new Response('', { status: 500 })
            : archiveJson({ posts: [archivePost()], nextCursor: 'next' }),
        () => new Response('', { status: 503 })
      )
    )
    expect((await getSubstackPosts()).map((p) => p.url)).toEqual([postUrl])
  })

  it.each([
    ['a failed request', () => Promise.reject(new Error('offline'))],
    ['a 429', () => new Response('', { status: 429 })],
    ['an HTML body', () => new Response('<html>', { status: 200 })],
  ])('falls back to the RSS feed after %s', async (_name, archive) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', substackFetch(archive))
    const [post] = await getSubstackPosts()
    expect(post.title).toBe('A Community, Not a Product')
    expect(post.section).toBeNull()
    expect(error).toHaveBeenCalled()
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

describe('getSubstackContents', () => {
  const posts = (...slugs: string[]) =>
    slugs.map((slug) => ({
      url: `${SUBSTACK_URL}/p/${slug}`,
    })) as SubstackPost[]
  const body = (body_html: unknown) =>
    new Response(JSON.stringify({ body_html }), { status: 200 })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reads each text from its own address and keeps it for a day', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      body(`text of ${url.split('/').at(-1)}`)
    )
    vi.stubGlobal('fetch', fetchMock)
    expect([...(await getSubstackContents(posts('a', 'b')))]).toEqual([
      [`${SUBSTACK_URL}/p/a`, 'text of a'],
      [`${SUBSTACK_URL}/p/b`, 'text of b'],
    ])
    expect(fetchMock).toHaveBeenCalledWith(
      `${SUBSTACK_URL}/api/v1/posts/a`,
      expect.objectContaining({
        next: { revalidate: 86400 },
        headers: { 'User-Agent': expect.any(String) },
        signal: expect.any(AbortSignal),
      })
    )
  })

  it('leaves out only the texts it cannot read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/gone')) return new Response('', { status: 404 })
        if (url.endsWith('/stalled')) throw new Error('timeout')
        return body(url.endsWith('/empty') ? null : 'text')
      })
    )
    const found = await getSubstackContents(
      posts('gone', 'stalled', 'empty', 'good')
    )
    expect([...found.keys()]).toEqual([`${SUBSTACK_URL}/p/good`])
  })

  it('asks only for plain post names', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const odd = posts('../../api/v1/x', 'a?b=c', '')
    expect((await getSubstackContents(odd)).size).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks for five at a time', async () => {
    let open = 0
    let most = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        most = Math.max(most, ++open)
        await new Promise((resolve) => setTimeout(resolve, 1))
        open--
        return body('text')
      })
    )
    const many = posts(...Array.from({ length: 12 }, (_, i) => `p${i}`))
    expect((await getSubstackContents(many)).size).toBe(12)
    expect(most).toBe(5)
  })
})
