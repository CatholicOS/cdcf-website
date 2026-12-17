import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./wordpress/api', () => ({
  getPosts: vi.fn(),
  getPostContents: vi.fn(),
  getAuthors: vi.fn(async () => []),
  getSubstackAuthors: vi.fn(async () => []),
  getTagNames: vi.fn(async () => new Map()),
}))
vi.mock('./substack', () => ({
  getSubstackPosts: vi.fn(),
  getSubstackContents: vi.fn(),
}))

import type { FeedEntry } from './blog-list'
import {
  htmlToText,
  queryWords,
  searchBlog,
  searchEntries,
} from './blog-search'
import {
  getSubstackContents,
  getSubstackPosts,
  type SubstackPost,
} from './substack'
import { getPostContents, getPosts } from './wordpress/api'
import type { WPPost } from './wordpress/types'

const wp = (
  title: string,
  over: { excerpt?: string; byline?: string; tag?: string } = {}
): FeedEntry => ({
  kind: 'wp',
  post: { slug: title, title, excerpt: over.excerpt ?? '' } as WPPost,
  byline: over.byline ? [{ name: over.byline, href: null }] : [],
  tags: over.tag ? [{ slug: 'x', name: over.tag }] : [],
})
const substack = (title: string, section: string | null): FeedEntry => ({
  kind: 'substack',
  post: { url: title, title, excerpt: '', section } as SubstackPost,
  byline: [],
  tags: [],
})
/** An HTML element. */
const el = (tag: string, ...content: string[]) =>
  ['<', tag, '>', ...content, '</', tag, '>'].join('')
/** The titles found, with no article text unless given. */
const find = (
  entries: FeedEntry[],
  query: string,
  texts = new Map<FeedEntry, string>()
) => searchEntries(entries, query, texts).map((entry) => entry.post.title)

describe('queryWords', () => {
  it('ignores case, accents and punctuation', () => {
    expect(queryWords('  Comunità, OPEN-source ')).toEqual([
      'comunita',
      'open',
      'source',
    ])
  })

  it.each([
    ['Cœur', 'coeur'],
    ['ŒUVRE', 'oeuvre'],
    ['groß', 'gross'],
    ['cæcum', 'caecum'],
  ])('reads %s and %s alike', (a, b) => {
    expect(queryWords(a)).toEqual([b])
    expect(queryWords(b)).toEqual([b])
  })

  it('finds no words in punctuation', () => {
    expect(queryWords('"?!"')).toEqual([])
  })

  it('reads straight and curly apostrophes alike', () => {
    expect(queryWords("l'Église")).toEqual(['l', 'eglise'])
    expect(queryWords('l’Église')).toEqual(['l', 'eglise'])
  })
})

describe('htmlToText', () => {
  it('neither joins nor splits words, and decodes entities', () => {
    const text = htmlToText(
      el('p', 'One') +
        el('p', 't', el('b', 'w'), 'o &amp; three') +
        el('p', 'four')
    )
    expect(queryWords(text)).toEqual(['one', 'two', 'three', 'four'])
  })

  it('leaves out addresses, styles and scripts', () => {
    const html =
      '<style>.red{}</style><script>var blue</script><a href="/green">link</a>'
    expect(queryWords(htmlToText(html))).toEqual(['link'])
  })
})

describe('searchEntries', () => {
  it.each([
    ['title', wp('Builders')],
    ['excerpt', wp('A', { excerpt: '<p>For <em>build</em>ers</p>' })],
    ['author', wp('A', { byline: 'Ann Builder' })],
    ['tag', wp('A', { tag: 'building' })],
    ['section', substack('A', 'Building blocks')],
  ])('finds a word in the %s', (_, entry) => {
    expect(searchEntries([entry, wp('Other')], 'build', new Map())).toEqual([
      entry,
    ])
  })

  it('finds a word in the full text', () => {
    const entry = wp('A')
    expect(
      find([entry, wp('B')], 'build', new Map([[entry, 'we build']]))
    ).toEqual(['A'])
  })

  it('matches words from their beginning only', () => {
    expect(find([wp('Builders')], 'uild')).toEqual([])
  })

  it('wants every word, wherever each one is', () => {
    const entries = [
      wp('Digital tools', { byline: 'Stephanie Quesnelle' }),
      wp('Digital life', { byline: 'Stephanie Quesnelle' }),
    ]
    expect(find(entries, 'quesnelle tools')).toEqual(['Digital tools'])
  })

  it('decodes entities in a title', () => {
    expect(find([wp('Faith&#8217;s tools')], 'faith’s')).toHaveLength(1)
  })

  it('reads a Substack title as text, not HTML', () => {
    expect(find([substack('Why a<b and b>c', null)], 'and')).toHaveLength(1)
  })

  it('puts title matches first, each group newest first', () => {
    const entries = [
      wp('New text', { excerpt: 'tools' }),
      wp('New tools'),
      wp('Text', { excerpt: 'tools' }),
      wp('Tools'),
    ]
    expect(find(entries, 'tools')).toEqual([
      'New tools',
      'Tools',
      'New text',
      'Text',
    ])
  })

  it.each(['', '  ', '?!'])('finds nothing for "%s"', (query) => {
    expect(find([wp('A')], query)).toEqual([])
  })
})

describe('searchBlog', () => {
  const post = { slug: 'wp', title: 'Commons', date: '2026-06-06' } as WPPost
  const newsletter = {
    url: 'https://substack/p/s',
    title: 'Letter',
    excerpt: '',
    authors: [] as SubstackPost['authors'],
    date: '2026-12-01',
  } as SubstackPost
  const titles = async (query: string) =>
    (await searchBlog('it', query)).entries.map((entry) => entry.post.title)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getPosts).mockResolvedValue([post])
    vi.mocked(getSubstackPosts).mockResolvedValue([newsletter])
    // "hidden" is not among getPosts(): it is marked "hide from blog".
    vi.mocked(getPostContents).mockResolvedValue(
      new Map([
        ['wp', 'una parola'],
        ['hidden', 'segreto'],
      ])
    )
    vi.mocked(getSubstackContents).mockResolvedValue(
      new Map([[newsletter.url, 'a word']])
    )
  })

  it('finds words that are only in a full text', async () => {
    expect(await titles('parola')).toEqual(['Commons'])
    expect(await titles('word')).toEqual(['Letter'])
    expect(getPostContents).toHaveBeenCalledWith('it')
  })

  it('still finds titles when no text can be read', async () => {
    vi.mocked(getPostContents).mockResolvedValue(new Map())
    vi.mocked(getSubstackContents).mockResolvedValue(new Map())
    expect(await titles('commons')).toEqual(['Commons'])
  })

  it('says the results may be incomplete when WordPress cannot be read', async () => {
    vi.mocked(getPosts).mockResolvedValue(null)
    const results = await searchBlog('it', 'word')
    expect(results.entries.map((entry) => entry.post.title)).toEqual(['Letter'])
    expect(results.unavailable).toBe(true)
    expect((await searchBlog('it', 'commons')).unavailable).toBe(true)
  })

  it('is complete when WordPress can be read', async () => {
    expect((await searchBlog('it', 'commons')).unavailable).toBe(false)
  })

  it('never returns an article hidden from the blog', async () => {
    expect(await titles('segreto')).toEqual([])
  })

  it('finds a translated Substack article in its translation', async () => {
    vi.mocked(getPosts).mockResolvedValue([
      {
        ...post,
        postSettings: { hideFromBlog: null, substackUrl: newsletter.url },
      },
    ])
    expect(await titles('parola')).toEqual(['Commons'])
    expect(await titles('word')).toEqual([])
  })

  it('asks neither site when the query has no words', async () => {
    expect(await titles('?!')).toEqual([])
    expect(getPosts).not.toHaveBeenCalled()
    expect(getSubstackPosts).not.toHaveBeenCalled()
    expect(getPostContents).not.toHaveBeenCalled()
  })
})
