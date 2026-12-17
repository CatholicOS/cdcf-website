import type { Metadata } from 'next'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { getBlogEntries, groupByMonth } from '@/lib/blog-list'
import { canonicalAbsoluteUrl } from '@/lib/canonical'
import { defaultLocale } from '@/src/i18n/routing'
import ArticleIndex from '@/components/blog/ArticleIndex'
import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import SearchBox from '@/components/blog/SearchBox'

interface AllArticlesPageProps {
  params: Promise<{ lang: string }>
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

export async function generateMetadata({
  params,
}: AllArticlesPageProps): Promise<Metadata> {
  const { lang } = await params
  const t = await getTranslations({ locale: lang, namespace: 'blog' })
  const prefix = lang === defaultLocale ? '' : `${lang}/`
  return {
    title: t('allArticles'),
    alternates: {
      canonical: canonicalAbsoluteUrl(SITE_URL, `${prefix}blog/all`),
    },
  }
}

/** Every article's title, author and date, by year and month. */
export default async function AllArticlesPage({
  params,
}: AllArticlesPageProps) {
  const { lang } = await params
  setRequestLocale(lang)

  const [{ entries, unavailable }, t] = await Promise.all([
    getBlogEntries(lang),
    getTranslations('blog'),
  ])

  return (
    <div className="cdcf-section">
      <h1 className="cdcf-heading text-center text-3xl sm:text-4xl">
        {t('allArticles')}
      </h1>
      <div className="mt-6">
        <SearchBox />
      </div>
      {unavailable && <ArticlesUnavailable message={t('unavailable')} />}
      <ArticleIndex years={groupByMonth(entries)} locale={lang} />
    </div>
  )
}
