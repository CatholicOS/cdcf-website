import { defaultLocale, locales } from '@/src/i18n/routing'

/** Whether a slash-trimmed path starts with a non-default locale segment. */
function hasLocalePrefix(path: string): boolean {
  const first = path.split('/')[0]
  return (
    first !== defaultLocale && (locales as readonly string[]).includes(first)
  )
}

/** Strip leading and trailing slashes. */
function trimSlashes(value: string): string {
  return value.replace(/^\/+|\/+$/g, '')
}

/** A WordPress `uri` as a path for the locale-aware Link: `/it/x/` → `/x`. */
export function withoutLocalePrefix(uri: string): string {
  const path = trimSlashes(uri)
  return `/${hasLocalePrefix(path) ? path.split('/').slice(1).join('/') : path}`
}

/**
 * Compare a requested locale + slug against the resolved page's real
 * Polylang `uri` and return the canonical path to 308-redirect to, or
 * `null` when the request is already canonical.
 *
 * WPGraphQL resolves a page by its leaf slug regardless of language and
 * then `.translation(locale)` yields the requested-locale version — so any
 * locale prefix crossed with any language's slug returns 200 for the same
 * content (the GSC "duplicate, no user-selected canonical" reports). The
 * one true URL for a piece of content is its Polylang `uri`, and Polylang's
 * uri prefixing (`/it/…`, none for the default locale) matches next-intl's
 * `as-needed` scheme exactly — so the page's `uri` *is* the frontend path.
 */
export function canonicalRedirectPath(
  lang: string,
  slugSegments: string[] | undefined,
  pageUri: string | null | undefined
): string | null {
  if (!pageUri) return null

  const prefix = lang === defaultLocale ? '' : `${lang}/`
  const requested = trimSlashes(`${prefix}${slugSegments?.join('/') ?? ''}`)
  const canonical = trimSlashes(pageUri)
  if (canonical === requested) return null

  // A page with no translation in `lang` falls back to the English page,
  // whose uri has no locale prefix. Redirecting there loops: next-intl
  // sends an unprefixed path back to /<lang>/… for a visitor whose
  // NEXT_LOCALE cookie or Accept-Language names another language. Such a
  // page is rendered in place instead; its canonical link (generateMetadata)
  // still points at the English URL.
  if (lang !== defaultLocale && !hasLocalePrefix(canonical)) return null

  return `/${canonical}`
}

/** Build an absolute canonical URL from a site origin and a page `uri`. */
export function canonicalAbsoluteUrl(siteUrl: string, pageUri: string): string {
  // Trim both sides so a trailing slash on siteUrl (e.g. a NEXT_PUBLIC_SITE_URL
  // set as "https://…org/") doesn't produce a double slash in the canonical.
  return `${trimSlashes(siteUrl)}/${trimSlashes(pageUri)}`
}
