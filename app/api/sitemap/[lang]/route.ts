import type { NextRequest } from 'next/server'
import { locales, defaultLocale } from '@/src/i18n/routing'
import {
  getAllPages,
  getPostsForSitemap,
  getProjectsForSitemap,
  getAcademicCollaborationsForSitemap,
  getEventsForSitemap,
  getEventSeriesForSitemap,
} from '@/lib/wordpress/api'
import { getAuthorDirectory } from '@/lib/author-directory'
import { deriveAuthorSlug } from '@/lib/author-profile'
import { getBlogEntries, listTags } from '@/lib/blog-list'
import { tagHref } from '@/lib/blog-tags'

export const revalidate = 3600

const baseUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? 'https://catholicdigitalcommons.org'

function localePrefix(locale: string): string {
  return locale === defaultLocale ? '' : `/${locale}`
}

function buildUrl(locale: string, path: string): string {
  const prefix = localePrefix(locale)
  if (path === '/' || path === '') return `${baseUrl}${prefix || '/'}`
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  return `${baseUrl}${prefix}${cleanPath}`
}

function buildAlternateLinks(
  path: string,
  alternateLocales: readonly string[] = locales
): string {
  return alternateLocales
    .map(
      (locale) =>
        `      <xhtml:link rel="alternate" hreflang="${locale}" href="${buildUrl(locale, path)}" />`
    )
    .join('\n')
}

function buildAlternateLinksByLocale(
  pathByLocale: Map<string, string>
): string {
  const lines: string[] = []
  for (const locale of locales) {
    const path = pathByLocale.get(locale)
    if (path === undefined) continue
    lines.push(
      `      <xhtml:link rel="alternate" hreflang="${locale}" href="${buildUrl(locale, path)}" />`
    )
  }
  return lines.join('\n')
}

function urlEntry(
  loc: string,
  lastmod: string,
  changefreq: string,
  priority: number,
  path: string,
  alternateLocales?: readonly string[]
): string {
  return `  <url>
    <loc>${loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority.toFixed(1)}</priority>
${buildAlternateLinks(path, alternateLocales)}
  </url>`
}

function urlEntryByLocale(
  loc: string,
  lastmod: string,
  changefreq: string,
  priority: number,
  pathByLocale: Map<string, string>
): string {
  return `  <url>
    <loc>${loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority.toFixed(1)}</priority>
${buildAlternateLinksByLocale(pathByLocale)}
  </url>`
}

interface TranslatedItem {
  slug: string
  modified: string
  translations: { code: string; slug: string }[]
}

const knownLocales = new Set<string>(locales)

/**
 * One <url> per item at `${prefix}/${slug}`, with hreflang alternates for
 * each translation in a known locale (posts, projects, collaborations,
 * events, series).
 */
function translatedEntries(
  items: readonly TranslatedItem[],
  lang: string,
  prefix: string,
  changefreq: string
): string[] {
  return items.map((item) => {
    const ownPath = `${prefix}/${item.slug}`
    const pathByLocale = new Map<string, string>([[lang, ownPath]])
    for (const t of item.translations) {
      if (knownLocales.has(t.code)) {
        pathByLocale.set(t.code, `${prefix}/${t.slug}`)
      }
    }
    return urlEntryByLocale(
      buildUrl(lang, ownPath),
      item.modified,
      changefreq,
      0.6,
      pathByLocale
    )
  })
}

/**
 * The slugs of the tags each language has a page for. A tag page exists only
 * where a listed article has the tag, so this can differ by language.
 */
async function tagsByLocale(): Promise<Map<string, Set<string>>> {
  return new Map(
    await Promise.all(
      locales.map(
        async (locale) =>
          [locale, new Set(listTags(await getBlogEntries(locale)))] as const
      )
    )
  )
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ lang: string }> }
) {
  const { lang } = await params

  if (!locales.includes(lang as (typeof locales)[number])) {
    return new Response('Not Found', { status: 404 })
  }

  const [
    pages,
    posts,
    projects,
    collaborations,
    events,
    eventSeries,
    authors,
    tags,
  ] = await Promise.all([
    getAllPages(lang, { tags: ['sitemap'] }),
    getPostsForSitemap(lang, { tags: ['sitemap'] }),
    getProjectsForSitemap(lang, { tags: ['sitemap'] }),
    getAcademicCollaborationsForSitemap(lang, { tags: ['sitemap'] }),
    getEventsForSitemap(lang, { tags: ['sitemap'] }),
    getEventSeriesForSitemap(lang, { tags: ['sitemap'] }),
    // Authors are language-independent (the public slug is derived from the
    // display name, identical across locales), so this isn't fetched per-lang.
    getAuthorDirectory(),
    tagsByLocale(),
  ])

  const entries: string[] = []

  for (const page of pages) {
    // Polylang free can't share slugs across languages: every non-EN page has
    // an auto-collision suffix ("/about-2" IT, "/about-3" ES, ...). Use the
    // map of real per-locale URIs so loc and hreflang alternates both point at
    // WP's canonical URL for each language, not a derived /<lang>+<en-slug>.
    const ownPath = page.uriByLocale.get(lang) ?? page.enUri
    const isHome = page.enUri === '/'
    entries.push(
      urlEntryByLocale(
        buildUrl(lang, ownPath),
        page.modified,
        'weekly',
        isHome ? 1.0 : 0.8,
        page.uriByLocale
      )
    )
  }

  entries.push(
    ...translatedEntries(posts, lang, '/blog', 'daily'),
    ...translatedEntries(projects, lang, '/projects', 'weekly'),
    ...translatedEntries(
      collaborations,
      lang,
      '/academic-collaborations',
      'weekly'
    ),
    ...translatedEntries(events, lang, '/events', 'weekly'),
    ...translatedEntries(eventSeries, lang, '/events/series', 'weekly')
  )

  // Blog authors: the index page plus one page per author. The derived author slug is identical across locales, so each page
  // exists at the same path in every locale (default hreflang alternates).
  // Authors carry no per-entry modified date, so use the request time. The
  // index of all articles is listed with them, the same way.
  const listingLastmod = new Date().toISOString()
  entries.push(
    urlEntry(
      buildUrl(lang, '/blog/authors'),
      listingLastmod,
      'weekly',
      0.4,
      '/blog/authors'
    ),
    urlEntry(
      buildUrl(lang, '/blog/all'),
      listingLastmod,
      'weekly',
      0.5,
      '/blog/all'
    )
  )
  for (const { author } of authors) {
    const path = `/blog/authors/${deriveAuthorSlug(author)}`
    entries.push(
      urlEntry(buildUrl(lang, path), listingLastmod, 'monthly', 0.3, path)
    )
  }

  for (const slug of tags.get(lang) ?? []) {
    const path = tagHref(slug)
    entries.push(
      urlEntry(
        buildUrl(lang, path),
        listingLastmod,
        'weekly',
        0.3,
        path,
        locales.filter((locale) => tags.get(locale)?.has(slug))
      )
    )
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('\n')}
</urlset>`

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=600',
    },
  })
}
