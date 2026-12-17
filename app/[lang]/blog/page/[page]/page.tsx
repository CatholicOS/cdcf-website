import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { blogPageSize, getBlogEntries, paginate } from '@/lib/blog-list'
import { canonicalAbsoluteUrl } from '@/lib/canonical'
import { localizeHref } from '@/lib/localized-href'
import { getLocalizedPagePaths, getPage } from '@/lib/wordpress/api'
import { permanentRedirect } from '@/src/i18n/navigation'
import { defaultLocale } from '@/src/i18n/routing'
import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import BlogNav from '@/components/blog/BlogNav'
import SearchBox from '@/components/blog/SearchBox'
import BlogFeed from '@/components/sections/BlogFeed'

interface BlogListPageProps {
  params: Promise<{ lang: string; page: string }>
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

/**
 * The page of the list an address names, or null when there is none. Only
 * the plain number counts, so a page has one address ("02" is not page 2),
 * and only one small enough to be exact.
 * While WordPress cannot be read, a page past the end may still exist, so it
 * is shown empty, with a notice, rather than answered with a 404, and kept
 * out of search results (`unverified`).
 */
const loadPage = cache(async (lang: string, page: string) => {
  if (!/^[1-9]\d*$/.test(page) || !Number.isSafeInteger(Number(page))) {
    return null
  }
  const [blogPage, { entries, unavailable }] = await Promise.all([
    getPage('blog', lang),
    getBlogEntries(lang),
  ])
  const number = Number(page)
  const listed = paginate(entries, number, blogPageSize(blogPage))
  const current =
    listed ??
    (unavailable ? { entries: [], page: number, totalPages: number } : null)
  return (
    current && {
      ...current,
      unavailable,
      unverified: !listed,
      title: blogPage?.title || 'Blog',
    }
  )
})

export async function generateMetadata({
  params,
}: BlogListPageProps): Promise<Metadata> {
  const { lang, page } = await params
  const current = await loadPage(lang, page)
  if (!current) return {}
  const t = await getTranslations({ locale: lang, namespace: 'blog' })
  const label = t('pageOf', { page: current.page, total: current.totalPages })
  const title = `${current.title} – ${label}`
  if (current.unverified) return { title, robots: { index: false } }
  const prefix = lang === defaultLocale ? '' : `${lang}/`
  return {
    title,
    alternates: {
      canonical: canonicalAbsoluteUrl(
        SITE_URL,
        `${prefix}blog/page/${current.page}`
      ),
    },
  }
}

/** The blog list from page 2 on; page 1 is the Blog page itself. */
export default async function BlogListPage({ params }: BlogListPageProps) {
  const { lang, page } = await params
  setRequestLocale(lang)

  const blogPath = localizeHref('/blog', await getLocalizedPagePaths(lang))
  if (page === '1') permanentRedirect({ href: blogPath, locale: lang })

  const current = await loadPage(lang, page)
  if (!current) notFound()

  const t = await getTranslations('blog')
  return (
    <>
      <div className="cdcf-section relative z-10 -mb-28 pb-0 text-center">
        <h1 className="cdcf-heading text-3xl sm:text-4xl">{current.title}</h1>
        <div className="mt-6">
          <SearchBox />
        </div>
        {current.unavailable && (
          <ArticlesUnavailable message={t('unavailable')} />
        )}
      </div>
      <BlogFeed
        entries={current.entries}
        substackLabels={{
          badge: t('substackBadge'),
          language: lang === defaultLocale ? null : t('inEnglish'),
        }}
      />
      <BlogNav
        page={current.page}
        totalPages={current.totalPages}
        blogPath={blogPath}
      />
    </>
  )
}
