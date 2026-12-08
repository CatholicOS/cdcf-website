import { decodeEntities } from './decode-entities'
import type { WPPost } from './wordpress/types'

/** The Foundation's Substack publication (newsletter). */
export const SUBSTACK_URL = 'https://catholicdigitalcommons.substack.com'

/** How long the Blog page waits for the feed, headers and body together. */
const FEED_TIMEOUT_MS = 8000

/** A Substack post, as shown in the blog's article list. */
export interface SubstackPost {
  title: string
  /** Substack's subtitle: plain text, rendered as text. */
  excerpt: string
  url: string
  author: string
  /** ISO 8601. */
  date: string
  /** Cover image on Substack's CDN, or null. */
  image: string | null
}

/** One entry of the blog list: a WordPress article or a Substack post. */
export type FeedEntry =
  { kind: 'wp'; post: WPPost } | { kind: 'substack'; post: SubstackPost }

/** The text of the first `<tag>` in `xml`, CDATA unwrapped, or ''. */
function tagText(xml: string, tag: string): string {
  const open = xml.indexOf(`<${tag}>`)
  if (open === -1) return ''
  const start = open + tag.length + 2
  const end = xml.indexOf(`</${tag}>`, start)
  if (end === -1) return ''
  const raw = xml.slice(start, end).trim()
  if (raw.startsWith('<![CDATA[') && raw.endsWith(']]>')) {
    return raw.slice(9, -3).trim()
  }
  return decodeEntities(raw).trim()
}

/** The cover image from the RSS enclosure (Substack CDN or direct S3). */
function coverImage(itemXml: string): string | null {
  const match = /<enclosure\b[^>]*\burl="([^"]+)"/.exec(itemXml)
  const url = match ? decodeEntities(match[1]) : ''
  // Accept both Substack CDN URLs and direct S3 URLs
  if (url.startsWith('https://substackcdn.com/')) return url
  if (url.startsWith('https://substack-post-media.s3.amazonaws.com/'))
    return url
  return null
}

/**
 * The posts in Substack's RSS feed that link to our publication, with a
 * title and a valid date. Only the fields a card needs are read; the full
 * text stays on Substack.
 */
export function parseSubstackFeed(xml: string): SubstackPost[] {
  const posts: SubstackPost[] = []
  for (const chunk of xml.split('<item>').slice(1)) {
    const itemXml = chunk.split('</item>')[0]
    const title = tagText(itemXml, 'title')
    const url = tagText(itemXml, 'link')
    const time = Date.parse(tagText(itemXml, 'pubDate'))
    if (!title || !url.startsWith(`${SUBSTACK_URL}/p/`) || Number.isNaN(time)) {
      continue
    }
    posts.push({
      title,
      excerpt: tagText(itemXml, 'description'),
      url,
      author: tagText(itemXml, 'dc:creator'),
      date: new Date(time).toISOString(),
      image: coverImage(itemXml),
    })
  }
  return posts
}

/**
 * The publication's posts, refreshed hourly; none when Substack cannot be
 * reached, so the blog still shows its own articles.
 */
export async function getSubstackPosts(): Promise<SubstackPost[]> {
  try {
    const response = await fetch(`${SUBSTACK_URL}/feed`, {
      next: { revalidate: 3600 },
      // The Blog page waits for this; a stalled feed must not hold it (Node's
      // fetch has no overall deadline). Covers the body read too.
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    })
    if (!response.ok) {
      console.error(`Substack feed returned ${response.status}`)
      return []
    }
    return parseSubstackFeed(await response.text())
  } catch (error) {
    console.error('Failed to read the Substack feed:', error)
    return []
  }
}

/**
 * When a WordPress post was published, in UTC. Its `date` is site-local with
 * no zone, so it would be read in the server's zone; `dateGmt` is UTC, also
 * without a designator.
 */
function wordPressInstant(post: WPPost): number {
  const gmt = post.dateGmt
  if (gmt) return Date.parse(gmt.endsWith('Z') ? gmt : `${gmt}Z`)
  return Date.parse(post.date)
}

/** WordPress articles and Substack posts together, newest first. */
export function mergeFeed(
  posts: WPPost[],
  substack: SubstackPost[],
  limit: number
): FeedEntry[] {
  const entries: FeedEntry[] = [
    ...posts.map((post) => ({ kind: 'wp' as const, post })),
    ...substack.map((post) => ({ kind: 'substack' as const, post })),
  ]
  const time = (entry: FeedEntry) =>
    (entry.kind === 'wp'
      ? wordPressInstant(entry.post)
      : Date.parse(entry.post.date)) || 0
  return entries.sort((a, b) => time(b) - time(a)).slice(0, limit)
}
