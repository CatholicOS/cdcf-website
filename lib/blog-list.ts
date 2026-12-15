import { getSubstackPosts, type SubstackPost } from './substack'
import { getPosts } from './wordpress/api'
import type { WPPage, WPPost } from './wordpress/types'

/** Articles per page when the Blog page's Max Posts is not set. */
const DEFAULT_PAGE_SIZE = 6

/** One entry of the blog list: a WordPress article or a Substack post. */
export type FeedEntry =
  { kind: 'wp'; post: WPPost } | { kind: 'substack'; post: SubstackPost }

/**
 * When an entry was published, or null when it has no usable date. A
 * WordPress `date` is site-local with no zone, so it would be read in the
 * server's zone; `dateGmt` is UTC, also without a designator.
 */
export function entryDate(entry: FeedEntry): Date | null {
  const { post } = entry
  const gmt = entry.kind === 'wp' ? entry.post.dateGmt : null
  const time = Date.parse(
    gmt ? (gmt.endsWith('Z') ? gmt : `${gmt}Z`) : post.date
  )
  return Number.isNaN(time) ? null : new Date(time)
}

/** WordPress articles and Substack posts together, newest first. */
export function mergeFeed(
  posts: WPPost[],
  substack: SubstackPost[]
): FeedEntry[] {
  const entries: FeedEntry[] = [
    ...posts.map((post) => ({ kind: 'wp' as const, post })),
    ...substack.map((post) => ({ kind: 'substack' as const, post })),
  ]
  // Undated entries go last.
  const time = (entry: FeedEntry) => entryDate(entry)?.getTime() ?? 0
  return entries.sort((a, b) => time(b) - time(a))
}

/**
 * Every article the blog lists in this language, newest first: the visible
 * WordPress articles and all Substack posts.
 */
export async function getBlogEntries(locale: string): Promise<FeedEntry[]> {
  const [posts, substack] = await Promise.all([
    getPosts(locale),
    getSubstackPosts(),
  ])
  return mergeFeed(posts, substack)
}

/**
 * Articles per page: the Blog page's Max Posts, or 6 when it is not a
 * positive whole number.
 */
export function blogPageSize(page: WPPage | null): number {
  const size = page?.blogFields?.maxPosts
  return size && Number.isInteger(size) && size > 0 ? size : DEFAULT_PAGE_SIZE
}

/** One page of the blog list. */
export interface EntryPage {
  entries: FeedEntry[]
  page: number
  totalPages: number
}

/** Null when `page` is past the end; page 1 always exists, even empty. */
export function paginate(
  entries: FeedEntry[],
  page: number,
  size: number
): EntryPage | null {
  const totalPages = Math.max(1, Math.ceil(entries.length / size))
  if (page > totalPages) return null
  return {
    entries: entries.slice((page - 1) * size, page * size),
    page,
    totalPages,
  }
}

/** A year's entries by month. */
export interface YearGroup {
  year: number
  /** `month` is 1-12. */
  months: { month: number; entries: FeedEntry[] }[]
}

/**
 * A newest-first list grouped by UTC year and month. Undated entries are left
 * out.
 */
export function groupByMonth(entries: FeedEntry[]): YearGroup[] {
  const years: YearGroup[] = []
  for (const entry of entries) {
    const date = entryDate(entry)
    if (!date) continue
    const year = date.getUTCFullYear()
    const month = date.getUTCMonth() + 1
    if (years.at(-1)?.year !== year) years.push({ year, months: [] })
    const { months } = years[years.length - 1]
    if (months.at(-1)?.month !== month) months.push({ month, entries: [] })
    months[months.length - 1].entries.push(entry)
  }
  return years
}
