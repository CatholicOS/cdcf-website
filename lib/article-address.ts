import { routing } from '@/src/i18n/routing'
import type { WPPost } from './wordpress/types'

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

/** Pages that share an article's kind of address, `/blog/{slug}`. */
const NOT_ARTICLES = new Set(['all', 'authors', 'search'])

/**
 * Whether this is our copy of an article first published on Substack, rather
 * than a translation of one. Substack holds the original, so lists link there.
 */
export function isSubstackOriginal(
  post: Partial<Pick<WPPost, 'postSettings'>>
): boolean {
  return Boolean(
    post.postSettings?.substackUrl && !post.postSettings.translatedFrom?.[0]
  )
}

/** Locale-aware absolute URL (the default locale has no prefix). */
export function absoluteUrl(lang: string, path: string): string {
  const prefix = lang === routing.defaultLocale ? '' : `${lang}/`
  return `${SITE_URL}/${prefix}${path}`
}

/**
 * The address search engines should show for an article: on Substack for our
 * copy of one published there, otherwise its own. An article also opens under
 * the slugs of its translations, so the requested address may be another.
 */
export function canonicalArticleUrl(
  post: Pick<WPPost, 'slug' | 'postSettings'>,
  lang: string
): string {
  const substackUrl = post.postSettings?.substackUrl
  return substackUrl && isSubstackOriginal(post)
    ? substackUrl
    : absoluteUrl(lang, `blog/${post.slug}`)
}

/** Whether a path is an article's, with or without a locale. */
export function isArticlePath(pathname: string): boolean {
  const parts = pathname.split('/').filter(Boolean)
  if (routing.locales.some((locale) => locale === parts[0])) parts.shift()
  const [section, slug, ...deeper] = parts
  return (
    section === 'blog' &&
    slug !== undefined &&
    deeper.length === 0 &&
    !NOT_ARTICLES.has(slug)
  )
}
