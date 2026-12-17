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

/** Whether lists of articles and the sitemap include this one. */
export function isListed(post: Pick<WPPost, 'postSettings'>): boolean {
  return !post.postSettings?.hideFromBlog && !isSubstackOriginal(post)
}

/**
 * An article's translations for the sitemap, without our copy of an original
 * on Substack.
 */
export function listedTranslations({
  postSettings,
  translations,
}: Pick<WPPost, 'postSettings'> & {
  translations?: { language: { code: string }; slug: string }[]
}): { code: string; slug: string }[] {
  const onSubstack = postSettings?.substackUrl
    ? postSettings.translatedFrom?.[0]
    : null
  return (translations ?? [])
    .map(({ language, slug }) => ({ code: language.code.toLowerCase(), slug }))
    .filter(({ code }) => code !== onSubstack)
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
