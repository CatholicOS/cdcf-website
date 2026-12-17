import type { Metadata } from 'next'
import clsx from 'clsx'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { MAX_QUERY_LENGTH, queryWords, searchBlog } from '@/lib/blog-search'
import { Link } from '@/src/i18n/navigation'
import { defaultLocale } from '@/src/i18n/routing'
import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import SearchBox from '@/components/blog/SearchBox'
import BlogFeed from '@/components/sections/BlogFeed'

interface SearchPageProps {
  params: Promise<{ lang: string }>
  searchParams: Promise<{ q?: string | string[] }>
}

/** The query in the address, cut to size; '' when it has no words. */
async function readQuery(
  searchParams: SearchPageProps['searchParams']
): Promise<string> {
  const { q } = await searchParams
  const query = ((Array.isArray(q) ? q[0] : q) ?? '')
    .trim()
    .slice(0, MAX_QUERY_LENGTH)
  return queryWords(query).length > 0 ? query : ''
}

export async function generateMetadata({
  params,
  searchParams,
}: SearchPageProps): Promise<Metadata> {
  const { lang } = await params
  const query = await readQuery(searchParams)
  const t = await getTranslations({ locale: lang, namespace: 'blog' })
  return {
    title: query ? t('resultsFor', { query }) : t('searchArticles'),
    robots: { index: false, follow: true },
  }
}

/** The WordPress and Substack articles that match `?q=`. */
export default async function SearchPage({
  params,
  searchParams,
}: SearchPageProps) {
  const { lang } = await params
  setRequestLocale(lang)

  const query = await readQuery(searchParams)
  const [{ entries, unavailable }, t] = await Promise.all([
    query ? searchBlog(lang, query) : { entries: [], unavailable: false },
    getTranslations('blog'),
  ])

  return (
    <>
      <div
        className={clsx(
          'cdcf-section relative z-10 pb-0 text-center',
          entries.length > 0 ? '-mb-28' : '-mb-8'
        )}
      >
        <h1 className="cdcf-heading break-words text-3xl sm:text-4xl">
          {query ? t('resultsFor', { query }) : t('searchArticles')}
        </h1>
        <div className="mt-6">
          <SearchBox query={query} />
        </div>
        {unavailable && <ArticlesUnavailable message={t('unavailable')} />}
        {query && entries.length === 0 && !unavailable && (
          <p className="mt-12 text-gray-600">{t('noResults')}</p>
        )}
      </div>
      {entries.length > 0 && (
        <BlogFeed
          entries={entries}
          substackLabels={{
            badge: t('substackBadge'),
            language: lang === defaultLocale ? null : t('inEnglish'),
          }}
        />
      )}
      <p className="cdcf-section text-center text-sm">
        <Link
          href="/blog/all"
          className="font-semibold text-cdcf-navy underline-offset-4 hover:text-cdcf-gold hover:underline"
        >
          {t('allArticles')}
        </Link>
      </p>
    </>
  )
}
