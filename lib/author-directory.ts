import { getAuthors, getSubstackAuthors } from './wordpress/api'
import type { Nicename, WPAuthor, WPSubstackAuthor } from './wordpress/types'
import { deriveAuthorSlug } from './author-profile'
import type { SubstackPost } from './substack'

/** Someone with an author page, and how to find what they wrote. */
export interface DirectoryAuthor {
  author: WPAuthor
  /** Key of their WordPress articles, or null when they have none. */
  nicename: Nicename | null
  /** Key of their Substack articles, or null when they have none. */
  handle: string | null
}

/**
 * A Substack author as a WordPress author. Their nicename is not published,
 * because it can be made from an email address; the handle stands in as the
 * slug of last resort, for a name with no letters a slug can hold.
 */
function fromSubstack(writer: WPSubstackAuthor): WPAuthor {
  return {
    databaseId: writer.databaseId,
    name: writer.name,
    nickname: null,
    firstName: writer.firstName,
    lastName: writer.lastName,
    slug: writer.handle as Nicename,
    description: writer.description,
    url: writer.url,
    avatar: { url: writer.avatarUrl },
    authorProfile: {
      authorTeamMember: writer.teamMemberId
        ? { nodes: [{ databaseId: writer.teamMemberId }] }
        : null,
    },
  }
}

/**
 * Everyone with an author page: users with published articles, then users who
 * only have a Substack handle. Either list may be missing after an error.
 */
export async function getAuthorDirectory(): Promise<DirectoryAuthor[]> {
  const [authors, writers] = await Promise.all([
    getAuthors(),
    getSubstackAuthors(),
  ])
  const handles = new Map(writers.map((w) => [w.databaseId, w.handle]))
  const listed = new Set(authors.map((author) => author.databaseId))
  return [
    ...authors.map((author) => ({
      author,
      nicename: author.slug,
      handle: handles.get(author.databaseId) ?? null,
    })),
    ...writers
      .filter((writer) => !listed.has(writer.databaseId))
      .map((writer) => ({
        author: fromSubstack(writer),
        nicename: null,
        handle: writer.handle,
      })),
  ]
}

/**
 * The author behind an author page's slug. The slug is made from the name,
 * which WPGraphQL cannot look up; a nicename works too, so that links from
 * before still resolve.
 */
export function findAuthor(
  directory: DirectoryAuthor[],
  slug: string
): DirectoryAuthor | null {
  return (
    directory.find(({ author }) => deriveAuthorSlug(author) === slug) ??
    directory.find(({ nicename }) => nicename === slug) ??
    null
  )
}

/** The posts with this handle in their byline. */
export function postsByHandle(
  posts: SubstackPost[],
  handle: string | null
): SubstackPost[] {
  if (!handle) return []
  return posts.filter((post) => post.authors.some((a) => a.handle === handle))
}
