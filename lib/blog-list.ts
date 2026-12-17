import { getAuthorDirectory, type DirectoryAuthor } from './author-directory'
import {
  authorDisplayName,
  authorHref,
  deriveAuthorSlug,
} from './author-profile'
import { substackTags, wpTags, type BlogTag } from './blog-tags'
import { getSubstackPosts, type SubstackPost } from './substack'
import { getPosts, getTagNames } from './wordpress/api'
import type { WPPage, WPPost } from './wordpress/types'

/** Articles per page when the Blog page's Max Posts is not set. */
const DEFAULT_PAGE_SIZE = 6

/** One author of an article, and their author page when they have one. */
export interface BylinePerson {
  name: string
  href: string | null
}

/** A WordPress article or a Substack post. */
export type Article =
  { kind: 'wp'; post: WPPost } | { kind: 'substack'; post: SubstackPost }

/** One entry of the blog list: an article, who wrote it, and its tags. */
export type FeedEntry = Article & { byline: BylinePerson[]; tags: BlogTag[] }

/**
 * When an entry was published, or null when it has no usable date. A
 * WordPress `date` is site-local with no zone, so it would be read in the
 * server's zone; `dateGmt` is UTC, also without a designator.
 */
export function entryDate(entry: Article): Date | null {
  const { post } = entry
  const gmt = entry.kind === 'wp' ? entry.post.dateGmt : null
  const time = Date.parse(
    gmt ? (gmt.endsWith('Z') ? gmt : `${gmt}Z`) : post.date
  )
  return Number.isNaN(time) ? null : new Date(time)
}

/**
 * Someone in a byline: under their name on this site, with a link, when they
 * are in the directory; otherwise under the name the article gives.
 */
function bylinePerson(
  name: string,
  known: DirectoryAuthor | undefined
): BylinePerson {
  return known
    ? {
        name: authorDisplayName(known.author),
        href: authorHref(deriveAuthorSlug(known.author)),
      }
    : { name, href: null }
}

/**
 * WordPress articles and Substack posts together, newest first, with bylines
 * linked to the authors in `directory`. People are matched by nicename or
 * Substack handle, never by name. `tagNames` (`getTagNames`) gives Substack
 * tags the names WordPress has for them. A Substack post whose translation is
 * among `posts` is listed as that translation only.
 */
export function mergeFeed(
  posts: WPPost[],
  substack: SubstackPost[],
  directory: DirectoryAuthor[] = [],
  tagNames: Map<string, string> = new Map()
): FeedEntry[] {
  const translated = new Set(posts.map((p) => p.postSettings?.substackUrl))
  const untranslated = substack.filter(({ url }) => !translated.has(url))
  const entries: FeedEntry[] = [
    ...posts.map((post) => {
      const node = post.author?.node
      const known = directory.find(
        (d) => d.nicename && d.nicename === node?.slug
      )
      return {
        kind: 'wp' as const,
        post,
        byline: node?.name ? [bylinePerson(node.name, known)] : [],
        tags: wpTags(post.tags?.nodes),
      }
    }),
    ...untranslated.map((post) => ({
      kind: 'substack' as const,
      post,
      byline: post.authors.map(({ name, handle }) =>
        bylinePerson(
          name,
          directory.find((d) => d.handle && d.handle === handle)
        )
      ),
      tags: substackTags(post.tags, tagNames),
    })),
  ]
  // Undated entries go last.
  const time = (entry: FeedEntry) => entryDate(entry)?.getTime() ?? 0
  return entries.sort((a, b) => time(b) - time(a))
}

/**
 * Articles to show, and whether WordPress could not be read, in which case
 * they are only the Substack posts and the page should say so.
 */
export interface BlogList {
  entries: FeedEntry[]
  unavailable: boolean
}

/**
 * Every article the blog lists in this language, newest first: the visible
 * WordPress articles, and the Substack posts not translated into it.
 */
export async function getBlogEntries(locale: string): Promise<BlogList> {
  const [posts, substack, directory, tagNames] = await Promise.all([
    getPosts(locale),
    getSubstackPosts(),
    getAuthorDirectory(),
    getTagNames(locale),
  ])
  return {
    entries: mergeFeed(posts ?? [], substack, directory, tagNames),
    unavailable: posts === null,
  }
}

/**
 * The entries with the tag this slug names, and the tag; null when there are
 * none. The tag goes by the name a WordPress article has for it, if any.
 */
export function entriesWithTag(
  entries: FeedEntry[],
  slug: string
): { tag: BlogTag; entries: FeedEntry[] } | null {
  const tagged = entries.filter((e) => e.tags.some((t) => t.slug === slug))
  const namedBy = tagged.find((e) => e.kind === 'wp') ?? tagged[0]
  const tag = namedBy?.tags.find((t) => t.slug === slug)
  return tag ? { tag, entries: tagged } : null
}

/**
 * The slug of every tag that has a page in this language, each once. Asks
 * only for the articles: unlike `getBlogEntries`, no tag names or authors.
 */
export async function getTagSlugs(locale: string): Promise<string[]> {
  const [posts, substack] = await Promise.all([
    getPosts(locale),
    getSubstackPosts(),
  ])
  const tags = mergeFeed(posts ?? [], substack).flatMap((entry) => entry.tags)
  return [...new Set(tags.map(({ slug }) => slug))]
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
