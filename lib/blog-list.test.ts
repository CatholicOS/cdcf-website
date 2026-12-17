import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./wordpress/api', () => ({
  getPosts: vi.fn(),
  getAuthors: vi.fn(async () => []),
  getSubstackAuthors: vi.fn(async () => []),
  getTagNames: vi.fn(async () => new Map([['cdcf', 'CDCF (it)']])),
}))
vi.mock('./substack', () => ({ getSubstackPosts: vi.fn() }))

import {
  blogPageSize,
  entriesWithTag,
  entryDate,
  getBlogEntries,
  getTagSlugs,
  groupByMonth,
  mergeFeed,
  paginate,
  type FeedEntry,
} from './blog-list'
import type { DirectoryAuthor } from './author-directory'
import { getSubstackPosts, type SubstackPost } from './substack'
import { getAuthors, getPosts, getTagNames } from './wordpress/api'
import type { WPPage, WPPost } from './wordpress/types'

const wpPost = (slug: string, date: string | null) => ({ slug, date }) as WPPost
const ssPost = (url: string, date: string) =>
  ({ url, date, authors: [] as SubstackPost['authors'] }) as SubstackPost
const wp = (slug: string, date: string | null): FeedEntry => ({
  kind: 'wp',
  post: wpPost(slug, date),
  byline: [],
  tags: [],
})
const ids = (entries: FeedEntry[]) =>
  entries.map((e) => (e.kind === 'wp' ? e.post.slug : e.post.url))

describe('mergeFeed', () => {
  it("orders WordPress posts by their UTC time, not the server's zone", () => {
    // Local time 23:00 on 1 Dec at UTC-5 is 04:00 UTC on 2 Dec: newer than
    // a Substack post at 01:00 UTC on 2 Dec, whatever zone the server runs in.
    const late = {
      slug: 'late',
      date: '2026-12-01T23:00:00',
      dateGmt: '2026-12-02T04:00:00',
    } as WPPost
    const merged = mergeFeed([late], [ssPost('s', '2026-12-02T01:00:00.000Z')])
    expect(merged[0].kind).toBe('wp')
  })

  it('interleaves both sources, newest first', () => {
    const merged = mergeFeed(
      [wpPost('a', '2026-06-06T00:00:00'), wpPost('b', '2026-05-25T00:00:00')],
      [
        ssPost('s1', '2026-12-01T19:20:32.000Z'),
        ssPost('s2', '2026-05-30T00:00:00Z'),
      ]
    )
    expect(ids(merged)).toEqual(['s1', 'a', 's2', 'b'])
  })

  it('puts an undated entry last', () => {
    const merged = mergeFeed(
      [wpPost('none', null), wpPost('a', '2026-06-06T00:00:00')],
      []
    )
    expect(ids(merged)).toEqual(['a', 'none'])
  })
})

describe('an article translated from Substack', () => {
  const url = 'https://catholicdigitalcommons.substack.com/p/one'
  const original = {
    ...ssPost(url, '2026-12-01T19:20:32.000Z'),
    tags: [{ slug: 'hermes', name: 'Hermes' }],
  }
  const translation = {
    ...wpPost('uno', '2026-12-01T20:20:32'),
    dateGmt: '2026-12-01T19:20:32',
    postSettings: { hideFromBlog: null, substackUrl: url },
  } as WPPost

  it('is listed once, as the translation, in its own place', () => {
    const merged = mergeFeed(
      [wpPost('a', '2026-06-06T00:00:00'), translation],
      [ssPost('newer', '2026-12-06T00:00:00Z'), original]
    )
    expect(ids(merged)).toEqual(['newer', 'uno', 'a'])
  })

  it('stays a Substack card until there is a translation', () => {
    expect(ids(mergeFeed([], [original]))).toEqual([url])
  })

  it('is listed while Substack cannot be read', () => {
    expect(ids(mergeFeed([translation], []))).toEqual(['uno'])
  })

  it('leaves no page for a tag that only its Substack card had', async () => {
    vi.mocked(getPosts).mockResolvedValueOnce([translation])
    vi.mocked(getSubstackPosts).mockResolvedValueOnce([original])
    expect(await getTagSlugs('it')).toEqual([])
  })
})

describe('bylines', () => {
  const directory = [
    { author: { name: 'Ann R. Lee' }, nicename: 'ann_login', handle: 'ann' },
  ] as DirectoryAuthor[]
  const byline = (post: Partial<SubstackPost> | Partial<WPPost>) =>
    ('url' in post
      ? mergeFeed([], [post as SubstackPost], directory)
      : mergeFeed([post as WPPost], [], directory))[0].byline

  it('gives a Substack author their name and page on this site', () => {
    const authors = [
      { name: 'Ann Lee', handle: 'ann' },
      { name: 'Ben Roe', handle: 'ben' },
    ]
    expect(byline({ url: 's', authors })).toEqual([
      { name: 'Ann R. Lee', href: '/blog/authors/ann-r-lee' },
      { name: 'Ben Roe', href: null },
    ])
  })

  it('never matches on the name', () => {
    const authors = [{ name: 'Ann R. Lee', handle: null }]
    expect(byline({ url: 's', authors })).toEqual([
      { name: 'Ann R. Lee', href: null },
    ])
  })

  it('links the author of a WordPress article', () => {
    const author = (slug: string) =>
      ({ node: { name: 'Ann', slug } }) as WPPost['author']
    expect(byline({ slug: 'a', author: author('ann_login') })).toEqual([
      { name: 'Ann R. Lee', href: '/blog/authors/ann-r-lee' },
    ])
    expect(byline({ slug: 'a', author: author('other') })).toEqual([
      { name: 'Ann', href: null },
    ])
  })

  it('is empty for an article without an author', () => {
    expect(byline({ slug: 'a' })).toEqual([])
  })
})

describe('tags', () => {
  const cdcf = {
    ...wpPost('a', '2026-06-06T00:00:00'),
    tags: {
      nodes: [
        { name: 'La CDCF', slug: 'cdcf-it', translation: { slug: 'cdcf' } },
      ],
    },
  }
  const tagged = {
    ...ssPost('s', '2026-12-01T19:20:32.000Z'),
    tags: [
      { slug: 'cdcf', name: 'CDCF' },
      { slug: 'building', name: 'Building' },
    ],
  }

  it('finds both kinds of article by the English slug', () => {
    const entries = mergeFeed([cdcf], [tagged, ssPost('x', '2026-01-01')])
    const found = entriesWithTag(entries, 'cdcf')
    expect(ids(found?.entries ?? [])).toEqual(['s', 'a'])
    expect(found?.tag).toEqual({ slug: 'cdcf', name: 'La CDCF' })
    expect(entriesWithTag(entries, 'building')?.tag.name).toBe('Building')
  })

  it('is null for a tag no article has', () => {
    const entries = mergeFeed([cdcf], [tagged])
    expect(entriesWithTag(entries, 'cdcf-it')).toBeNull()
    expect(entriesWithTag(entries, 'other')).toBeNull()
  })

  it('keeps the WordPress articles of a tag without Substack', () => {
    const found = entriesWithTag(mergeFeed([cdcf], []), 'cdcf')
    expect(ids(found?.entries ?? [])).toEqual(['a'])
  })

  it('lists each slug once, asking only for the articles', async () => {
    vi.mocked(getPosts).mockResolvedValue([cdcf])
    vi.mocked(getSubstackPosts).mockResolvedValue([tagged])
    vi.mocked(getTagNames).mockClear()
    vi.mocked(getAuthors).mockClear()
    expect((await getTagSlugs('it')).sort()).toEqual(['building', 'cdcf'])
    expect(getPosts).toHaveBeenCalledWith('it')
    expect(getTagNames).not.toHaveBeenCalled()
    expect(getAuthors).not.toHaveBeenCalled()
  })

  it('names Substack tags as WordPress does', async () => {
    vi.mocked(getPosts).mockResolvedValue([])
    vi.mocked(getSubstackPosts).mockResolvedValue([tagged])
    const {
      entries: [entry],
    } = await getBlogEntries('it')
    expect(entry.tags.map((tag) => tag.name)).toEqual(['CDCF (it)', 'Building'])
    expect(getTagNames).toHaveBeenCalledWith('it')
  })
})

describe('getBlogEntries', () => {
  beforeEach(() => {
    vi.mocked(getPosts).mockResolvedValue([wpPost('a', '2026-06-06T00:00:00')])
    vi.mocked(getSubstackPosts).mockResolvedValue([
      ssPost('s', '2026-12-01T19:20:32.000Z'),
    ])
  })

  it("lists the language's articles with every Substack post", async () => {
    const list = await getBlogEntries('it')
    expect(ids(list.entries)).toEqual(['s', 'a'])
    expect(list.unavailable).toBe(false)
    expect(getPosts).toHaveBeenCalledWith('it')
  })

  it('keeps the WordPress articles when Substack yields nothing', async () => {
    vi.mocked(getSubstackPosts).mockResolvedValue([])
    expect(ids((await getBlogEntries('en')).entries)).toEqual(['a'])
  })

  it('says the list is incomplete when WordPress cannot be read', async () => {
    vi.mocked(getPosts).mockResolvedValue(null)
    const list = await getBlogEntries('en')
    expect(ids(list.entries)).toEqual(['s'])
    expect(list.unavailable).toBe(true)
  })

  it('still gives the Substack tags when WordPress cannot be read', async () => {
    vi.mocked(getPosts).mockResolvedValue(null)
    vi.mocked(getSubstackPosts).mockResolvedValue([
      {
        ...ssPost('t', '2026-12-01T19:20:32.000Z'),
        tags: [{ slug: 'cdcf', name: 'CDCF' }],
      } as SubstackPost,
    ])
    expect(await getTagSlugs('en')).toEqual(['cdcf'])
  })
})

const nine = Array.from({ length: 9 }, (_, i) =>
  wp(`p${i}`, '2026-06-06T00:00:00')
)

describe('paginate', () => {
  it('cuts the list into pages', () => {
    expect(paginate(nine, 1, 6)?.entries).toHaveLength(6)
    expect(paginate(nine, 2, 6)).toMatchObject({ page: 2, totalPages: 2 })
    expect(ids(paginate(nine, 2, 6)?.entries ?? [])).toEqual(['p6', 'p7', 'p8'])
  })

  it('has no empty last page on an exact multiple', () => {
    expect(paginate(nine, 1, 9)?.totalPages).toBe(1)
    expect(paginate(nine, 2, 9)).toBeNull()
  })

  it('keeps page 1 of an empty list', () => {
    expect(paginate([], 1, 6)).toEqual({ entries: [], page: 1, totalPages: 1 })
  })
})

describe('blogPageSize', () => {
  it.each([
    [9, 9],
    [0, 6],
    [-3, 6],
    [2.5, 6],
    [null, 6],
  ])('%s → %s', (maxPosts, size) => {
    expect(blogPageSize({ blogFields: { maxPosts } } as WPPage)).toBe(size)
  })

  it('is 6 without a page', () => expect(blogPageSize(null)).toBe(6))
})

describe('entryDate', () => {
  it('is null without a usable date', () => {
    expect(entryDate(wp('a', null))).toBeNull()
    expect(entryDate(wp('a', 'soon'))).toBeNull()
  })
})

describe('groupByMonth', () => {
  it('groups by UTC year and month, newest first, skipping undated entries', () => {
    const groups = groupByMonth(
      mergeFeed(
        [
          { slug: 'feb', dateGmt: '2026-02-15T15:56:54' },
          { slug: 'none', date: null },
          { slug: 'jan', dateGmt: '2027-01-01T00:30:00' },
        ] as unknown as WPPost[],
        [ssPost('s', '2026-12-31T23:30:00.000Z')]
      )
    )
    expect(groups.map((y) => [y.year, y.months.map((m) => m.month)])).toEqual([
      [2027, [1]],
      [2026, [12, 2]],
    ])
    expect(ids(groups[1].months[0].entries)).toEqual(['s'])
  })
})
