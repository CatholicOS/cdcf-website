import { describe, expect, it } from 'vitest'

import type { FeedEntry } from './blog-list'
import { htmlToText, queryWords, searchEntries } from './blog-search'
import type { SubstackPost } from './substack'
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
    const text = htmlToText('<p>One</p><p>t<b>w</b>o &amp; three<br>four</p>')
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
