import { decodeEntities } from './decode-entities'
import type { WPTag } from './wordpress/types'

/** A tag of a WordPress or Substack article, as readers see it. */
export interface BlogTag {
  /**
   * What identifies the tag on both sites, and its address in every
   * language: the English slug, decoded and lowercase.
   */
  slug: string
  name: string
}

/** A slug from an address or from WordPress, or null when malformed. */
export function decodeTagSlug(param: string): string | null {
  try {
    return decodeURIComponent(param).toLowerCase()
  } catch {
    return null
  }
}

/** The address of a tag's page, without the language. */
export function tagHref(slug: string): string {
  return `/blog/tag/${encodeURIComponent(slug)}`
}

/** The tags with each slug once; the first one stays. */
function uniqueTags(tags: BlogTag[]): BlogTag[] {
  const seen = new Set<string>()
  return tags.filter(({ slug }) => !seen.has(slug) && seen.add(slug))
}

/**
 * The tags of a WordPress article. Polylang gives each language its own tag,
 * so the English translation's slug is what they share; a tag without one
 * goes by its own. WordPress percent-encodes slugs outside ASCII.
 */
export function wpTags(nodes: WPTag[] | undefined): BlogTag[] {
  return uniqueTags(
    (nodes ?? []).flatMap(({ name, slug, translation }) => {
      const key = decodeTagSlug(translation?.slug ?? slug)
      return key ? [{ slug: key, name: decodeEntities(name) }] : []
    })
  )
}

/**
 * The tags of a Substack post, under the names WordPress has for them in the
 * reader's language (`getTagNames`), or else Substack's own.
 */
export function substackTags(
  tags: BlogTag[] | undefined,
  names: Map<string, string>
): BlogTag[] {
  return uniqueTags(
    (tags ?? []).map(({ slug, name }) => ({
      slug,
      name: names.get(slug) ?? name,
    }))
  )
}
