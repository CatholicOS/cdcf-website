import { getBlogEntries, type BlogList, type FeedEntry } from './blog-list'
import { decodeEntities } from './decode-entities'
import { getSubstackContents } from './substack'
import { getPostContents } from './wordpress/api'

/** Longer queries are cut here. */
export const MAX_QUERY_LENGTH = 200

/** Elements whose content readers do not see. */
const HIDDEN = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi

/** Tags that can stand inside a word. */
const INLINE = /<\/?(?:a|b|strong|em|i|span|code|mark|sub|sup)(?:\s[^>]*)?>/gi

/**
 * The words of an HTML text, for matching. Not safe to render: what is left
 * may still hold markup.
 */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(HIDDEN, ' ')
      .replace(INLINE, '')
      .replace(/<[^>]*>/g, ' ')
  )
}

/** Letters that Unicode does not take apart, as people type them. */
const LIGATURES: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss' }

/** The words of a text, without case, accents, ligatures or punctuation. */
export function queryWords(query: string): string[] {
  return query
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[œæß]/g, (letter) => LIGATURES[letter])
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/**
 * An entry's title, and everything else about it that a search looks at
 * besides its full text. WordPress gives HTML, Substack plain text.
 */
function entryTexts(entry: FeedEntry): { title: string; rest: string } {
  const { title, excerpt } = entry.post
  const names = [...entry.byline, ...entry.tags].map(({ name }) => name)
  return entry.kind === 'wp'
    ? {
        title: htmlToText(title),
        rest: [htmlToText(excerpt ?? ''), ...names].join(' '),
      }
    : { title, rest: [excerpt, entry.post.section ?? '', ...names].join(' ') }
}

/** Whether each word of the query begins some word of the text. */
function matches(wanted: string[], text: string): boolean {
  const words = queryWords(text)
  return wanted.every((word) => words.some((w) => w.startsWith(word)))
}

/**
 * The entries with every word of the query, those with all of them in the
 * title first; otherwise in the order given. `texts` holds the full texts
 * that could be read. A query without words finds nothing.
 */
export function searchEntries(
  entries: FeedEntry[],
  query: string,
  texts: Map<FeedEntry, string>
): FeedEntry[] {
  const wanted = queryWords(query)
  if (wanted.length === 0) return []

  const inTitle: FeedEntry[] = []
  const elsewhere: FeedEntry[] = []
  for (const entry of entries) {
    const { title, rest } = entryTexts(entry)
    if (matches(wanted, title)) {
      inTitle.push(entry)
    } else if (matches(wanted, `${title} ${rest} ${texts.get(entry) ?? ''}`)) {
      elsewhere.push(entry)
    }
  }
  return [...inTitle, ...elsewhere]
}

/**
 * The blog's articles in this language that match a query, WordPress and
 * Substack together. A text that cannot be read only means that its article
 * is found by the rest.
 */
export async function searchBlog(
  locale: string,
  query: string
): Promise<BlogList> {
  if (queryWords(query).length === 0) {
    return { entries: [], unavailable: false }
  }

  const { entries, unavailable } = await getBlogEntries(locale)
  const [wordpress, substack] = await Promise.all([
    getPostContents(locale),
    getSubstackContents(
      entries.flatMap((entry) =>
        entry.kind === 'substack' ? [entry.post] : []
      )
    ),
  ])
  const texts = new Map(
    entries.map((entry) => [
      entry,
      htmlToText(
        (entry.kind === 'wp'
          ? wordpress.get(entry.post.slug)
          : substack.get(entry.post.url)) ?? ''
      ),
    ])
  )
  return { entries: searchEntries(entries, query, texts), unavailable }
}
