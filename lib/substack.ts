import { decodeEntities } from './decode-entities'
import type { WPPost } from './wordpress/types'

/** The Foundation's Substack publication (newsletter). */
export const SUBSTACK_URL = 'https://catholicdigitalcommons.substack.com'

/** How long the Blog page waits for the feed, headers and body together. */
const FEED_TIMEOUT_MS = 8000

/** Posts per archive request: Substack rejects a `limit` above 25. */
const ARCHIVE_PAGE_SIZE = 25

/** Archive pages read at most, well past what the RSS feed carries. */
const ARCHIVE_MAX_PAGES = 4

/** Substack's API may refuse clients that do not name themselves. */
const USER_AGENT =
  'CatholicDigitalCommons-website (+https://catholicdigitalcommons.org)'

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
  /**
   * The Substack section the post was published in (e.g. "Essays &
   * Analysis"), or null when it has none or the archive could not be read.
   * Substack data, so it is shown untranslated.
   */
  section?: string | null
}

/** One page of Substack's archive API, reduced to what the blog uses. */
export interface SubstackArchivePage {
  /** Post URL (`canonical_url`, the RSS `<link>`) → section name. */
  sections: Map<string, string>
  /** Where the next page starts, or null on the last page. */
  nextCursor: string | null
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
      section: null,
    })
  }
  return posts
}

/** A non-empty trimmed string, or null. */
function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * The sections in one page of `/api/v1/archive` JSON: `{ posts, nextCursor }`
 * (a bare array of posts is accepted too). Posts without a URL or a section
 * are skipped; anything malformed yields an empty page.
 */
export function parseSubstackArchive(json: unknown): SubstackArchivePage {
  const sections = new Map<string, string>()
  const body =
    json && typeof json === 'object' && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : {}
  const posts = Array.isArray(json) ? json : body.posts
  if (Array.isArray(posts)) {
    for (const post of posts) {
      if (!post || typeof post !== 'object') continue
      const fields = post as Record<string, unknown>
      const url = nonEmpty(fields.canonical_url)
      const section = nonEmpty(fields.section_name)
      if (url && section) sections.set(url, section)
    }
  }
  return { sections, nextCursor: nonEmpty(body.nextCursor) }
}

/** Fetch options shared by the feed and the archive. */
function substackInit(signal: AbortSignal): RequestInit {
  return {
    headers: { 'User-Agent': USER_AGENT },
    next: { revalidate: 3600 },
    // The Blog page waits for these; a stalled request must not hold it
    // (Node's fetch has no overall deadline). Covers the body read too.
    signal,
  }
}

/** The publication's posts from the RSS feed; none when it fails. */
async function readFeed(signal: AbortSignal): Promise<SubstackPost[]> {
  try {
    const response = await fetch(`${SUBSTACK_URL}/feed`, substackInit(signal))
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
 * Post URL → section name, from the archive API (the RSS feed carries no
 * sections). Best effort: pages read before a failure are kept, and a
 * failure only leaves posts without a section.
 */
async function readSections(signal: AbortSignal): Promise<Map<string, string>> {
  const sections = new Map<string, string>()
  let cursor: string | null = null
  try {
    for (let page = 0; page < ARCHIVE_MAX_PAGES; page++) {
      const params = new URLSearchParams({
        sort: 'new',
        limit: String(ARCHIVE_PAGE_SIZE),
      })
      if (cursor) params.set('cursor', cursor)
      const response = await fetch(
        `${SUBSTACK_URL}/api/v1/archive?${params}`,
        substackInit(signal)
      )
      if (!response.ok) {
        console.error(`Substack archive returned ${response.status}`)
        break
      }
      const result = parseSubstackArchive(await response.json())
      for (const [url, name] of result.sections) sections.set(url, name)
      cursor = result.nextCursor
      if (!cursor) break
    }
  } catch (error) {
    console.error('Failed to read the Substack archive:', error)
  }
  return sections
}

/**
 * The publication's posts, refreshed hourly, each with its section when the
 * archive could be read; none when the feed cannot be reached, so the blog
 * still shows its own articles.
 */
export async function getSubstackPosts(): Promise<SubstackPost[]> {
  // One deadline for both: the page waits for whichever is slower.
  const signal = AbortSignal.timeout(FEED_TIMEOUT_MS)
  const [posts, sections] = await Promise.all([
    readFeed(signal),
    readSections(signal),
  ])
  return posts.map((post) => ({
    ...post,
    section: sections.get(post.url) ?? null,
  }))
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
