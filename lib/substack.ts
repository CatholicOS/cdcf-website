import type { BlogTag } from './blog-tags'
import { decodeEntities } from './decode-entities'

/** The Foundation's Substack publication (newsletter). */
export const SUBSTACK_URL = 'https://catholicdigitalcommons.substack.com'

/** How long a page waits for Substack, headers and body together. */
const SUBSTACK_TIMEOUT_MS = 8000

/** Full texts asked for at the same time. */
const CONTENT_REQUESTS = 5

/** Posts per archive request: Substack rejects a `limit` above 25. */
const ARCHIVE_PAGE_SIZE = 25

/** Archive pages read at most: 500 posts. */
const ARCHIVE_MAX_PAGES = 20

/**
 * Where a post's cover image may come from: Substack's CDN and storage, and
 * Unsplash, whose stock photos can be picked in the Substack editor. Each
 * host also needs an entry in `next.config.ts`.
 */
const IMAGE_ORIGINS = [
  'https://substackcdn.com/',
  'https://substack-post-media.s3.amazonaws.com/',
  'https://images.unsplash.com/',
]

/** Substack's API may refuse clients that do not name themselves. */
const USER_AGENT =
  'CatholicDigitalCommons-website (+https://catholicdigitalcommons.org)'

/** One name in a post's byline. */
export interface SubstackByline {
  name: string
  /** Lowercase, without the "@"; null when unknown, as in the RSS feed. */
  handle: string | null
}

/** A Substack post, as shown in the blog's article list. */
export interface SubstackPost {
  title: string
  /** Substack's subtitle: plain text, rendered as text. */
  excerpt: string
  url: string
  authors: SubstackByline[]
  /** ISO 8601. */
  date: string
  /** Cover image from one of `IMAGE_ORIGINS`, or null. */
  image: string | null
  /**
   * The Substack section the post was published in (e.g. "Essays &
   * Analysis"), or null when it has none or the post came from the RSS feed.
   * Substack data, so it is shown untranslated.
   */
  section?: string | null
  /** Its visible tags, under Substack's names; the RSS feed has none. */
  tags?: BlogTag[]
}

/** One page of Substack's archive API, reduced to what the blog uses. */
export interface SubstackArchivePage {
  posts: SubstackPost[]
  /** Where the next page starts, or null on the last page. */
  nextCursor: string | null
}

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

/** The cover image's URL when it is on an allowed host, or null. */
function substackImage(url: string): string | null {
  return IMAGE_ORIGINS.some((origin) => url.startsWith(origin)) ? url : null
}

/** The cover image from the RSS enclosure. */
function coverImage(itemXml: string): string | null {
  const match = /<enclosure\b[^>]*\burl="([^"]+)"/.exec(itemXml)
  return match ? substackImage(decodeEntities(match[1])) : null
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
    const creator = tagText(itemXml, 'dc:creator')
    posts.push({
      title,
      excerpt: tagText(itemXml, 'description'),
      url,
      authors: creator ? [{ name: creator, handle: null }] : [],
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

/** `value` as an object with unknown fields; empty for anything else. */
function fieldsOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** One archive post, or null when it has no title, date or own URL. */
function parseArchivePost(value: unknown): SubstackPost | null {
  const fields = fieldsOf(value)
  const title = nonEmpty(fields.title)
  const url = nonEmpty(fields.canonical_url)
  const time = Date.parse(nonEmpty(fields.post_date) ?? '')
  if (!title || !url?.startsWith(`${SUBSTACK_URL}/p/`) || Number.isNaN(time)) {
    return null
  }
  const bylines = Array.isArray(fields.publishedBylines)
    ? fields.publishedBylines
    : []
  const tags = Array.isArray(fields.postTags) ? fields.postTags : []
  return {
    title,
    excerpt: nonEmpty(fields.subtitle) ?? nonEmpty(fields.description) ?? '',
    url,
    authors: bylines.map(fieldsOf).flatMap((byline) => {
      const name = nonEmpty(byline.name)
      const handle = nonEmpty(byline.handle)?.toLowerCase() ?? null
      return name ? [{ name, handle }] : []
    }),
    date: new Date(time).toISOString(),
    image: substackImage(nonEmpty(fields.cover_image) ?? ''),
    section: nonEmpty(fields.section_name),
    tags: tags.map(fieldsOf).flatMap((tag) => {
      const name = nonEmpty(tag.name)
      const slug = nonEmpty(tag.slug)?.toLowerCase()
      return name && slug && tag.hidden !== true ? [{ slug, name }] : []
    }),
  }
}

/**
 * The posts in one page of `/api/v1/archive` JSON: `{ posts, nextCursor }`
 * (a bare array of posts is accepted too), by the same rules as the feed.
 * Anything malformed yields an empty page.
 */
export function parseSubstackArchive(json: unknown): SubstackArchivePage {
  const body = fieldsOf(json)
  const posts = Array.isArray(json) ? json : body.posts
  return {
    posts: Array.isArray(posts)
      ? posts.map(parseArchivePost).filter((post) => post !== null)
      : [],
    nextCursor: nonEmpty(body.nextCursor),
  }
}

/** Fetch options shared by every request; `revalidate` is in seconds. */
function substackInit(signal: AbortSignal, revalidate = 3600): RequestInit {
  return {
    headers: { 'User-Agent': USER_AGENT },
    next: { revalidate },
    // Pages wait for these; a stalled request must not hold them
    // (Node's fetch has no overall deadline). Covers the body read too.
    signal,
  }
}

/** The latest posts, from the RSS feed; none when it fails. */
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
 * Every post, from the archive API. Best effort: pages read before a failure
 * are kept.
 */
async function readArchive(signal: AbortSignal): Promise<SubstackPost[]> {
  // By URL: a post published between two requests shifts the pages, so the
  // same post can come back twice.
  const posts = new Map<string, SubstackPost>()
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
      for (const post of result.posts) posts.set(post.url, post)
      cursor = result.nextCursor
      if (!cursor) break
    }
  } catch (error) {
    console.error('Failed to read the Substack archive:', error)
  }
  return [...posts.values()]
}

/**
 * All of the publication's posts, refreshed hourly. The RSS feed, which only
 * carries the latest ones and no sections or tags, stands in when the archive cannot
 * be read. None when neither can, so the blog still shows its own articles.
 */
export async function getSubstackPosts(): Promise<SubstackPost[]> {
  // One deadline for both, asked at once: a stalled archive would otherwise
  // use up the time before the feed is tried.
  const signal = AbortSignal.timeout(SUBSTACK_TIMEOUT_MS)
  const [archive, feed] = await Promise.all([
    readArchive(signal),
    readFeed(signal),
  ])
  return archive.length > 0 ? archive : feed
}

/** One post's full text as HTML, kept for a day; null when it has none. */
async function readContent(
  url: string,
  signal: AbortSignal
): Promise<string | null> {
  const slug = url.slice(`${SUBSTACK_URL}/p/`.length)
  if (!/^[\w-]+$/.test(slug)) return null
  try {
    // The host is fixed, and the slug is one plain path segment.
    const response = await fetch(
      // nosemgrep
      `${SUBSTACK_URL}/api/v1/posts/${slug}`,
      substackInit(signal, 86400)
    )
    if (!response.ok) {
      console.error('Substack post returned', response.status, slug)
      return null
    }
    return nonEmpty(fieldsOf(await response.json()).body_html)
  } catch (error) {
    console.error('Failed to read a Substack post:', slug, error)
    return null
  }
}

/**
 * The full text of these posts, as HTML, by URL. One deadline covers them
 * all; a post that could not be read in time is left out, and the next call
 * asks for it again.
 */
export async function getSubstackContents(
  posts: SubstackPost[]
): Promise<Map<string, string>> {
  const signal = AbortSignal.timeout(SUBSTACK_TIMEOUT_MS)
  const contents = new Map<string, string>()
  for (let i = 0; i < posts.length && !signal.aborted; i += CONTENT_REQUESTS) {
    const group = posts.slice(i, i + CONTENT_REQUESTS)
    const texts = await Promise.all(
      group.map(({ url }) => readContent(url, signal))
    )
    texts.forEach((text, n) => {
      if (text) contents.set(group[n].url, text)
    })
  }
  return contents
}
