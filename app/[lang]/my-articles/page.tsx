import { redirect } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { auth } from '@/lib/auth'
import type { MyArticle, MyArticleList } from '@/lib/my-articles'
import { fetchMyArticles } from '@/lib/my-articles-api'
import { ReviewApiError } from '@/lib/review-api'
import { Link } from '@/src/i18n/navigation'
import { LocalTime } from '@/components/activity/LocalTime'
import { NewArticle } from '@/components/articles/NewArticle'
import { ReviewNotice } from '@/components/review/ReviewNotice'
import { SignInAgain } from '@/components/review/SignInAgain'

export const metadata = { robots: { index: false, follow: false } }

/** The signed-in author's own articles, and a way to start one. */
export default async function MyArticlesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>
}) {
  const session = await auth()
  if (!session?.user) redirect('/api/auth/signin')
  const t = await getTranslations('MyArticles')
  const locale = await getLocale()
  const raw = (await searchParams).page ?? '1'
  const page = /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : 1

  let list: MyArticleList
  try {
    list = await fetchMyArticles(session, page)
  } catch (err) {
    if (err instanceof ReviewApiError && err.status === 401) {
      return (
        <ReviewNotice
          title={t('title')}
          message={t('expired')}
          action={<SignInAgain />}
        />
      )
    }
    if (err instanceof ReviewApiError && err.status === 403) {
      return <ReviewNotice title={t('title')} message={t('notWriter')} />
    }
    throw err
  }

  return (
    <main className="cdcf-section">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <h1 className="cdcf-heading text-3xl">{t('title')}</h1>
          <p className="text-gray-600">{t('intro')}</p>
        </header>
        <NewArticle />
        {list.articles.length === 0 ? (
          <p className="text-gray-600">{t('empty')}</p>
        ) : (
          <ul className="divide-y divide-gray-200 rounded-md border border-gray-200">
            {list.articles.map((article) => (
              <Row
                key={article.id}
                article={article}
                locale={locale}
                title={article.title || t('untitled')}
                status={t(`status.${article.status}`)}
                view={t('view')}
                elsewhere={t(article.substack ? 'onSubstack' : 'locked')}
              />
            ))}
          </ul>
        )}
        {(page > 1 || list.has_more) && (
          <nav
            aria-label={t('pagination')}
            className="flex justify-between text-sm"
          >
            {page > 1 ? (
              <Link href={`/my-articles?page=${page - 1}`}>← {t('newer')}</Link>
            ) : (
              <span />
            )}
            {list.has_more && (
              <Link href={`/my-articles?page=${page + 1}`}>{t('older')} →</Link>
            )}
          </nav>
        )}
      </div>
    </main>
  )
}

function Row({
  article,
  locale,
  title,
  status,
  view,
  elsewhere,
}: {
  article: MyArticle
  locale: string
  title: string
  status: string
  view: string
  elsewhere: string
}) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
      <div className="min-w-0">
        {article.editable ? (
          <Link
            href={`/my-articles/${article.id}`}
            className="break-words font-medium text-cdcf-navy hover:underline"
          >
            {title}
          </Link>
        ) : (
          <>
            <span className="break-words font-medium">{title}</span>
            <span className="block text-xs text-gray-500">{elsewhere}</span>
          </>
        )}
      </div>
      <p className="text-sm text-gray-600">
        {article.lang.toUpperCase()} · {status}
        {' · '}
        <LocalTime
          seconds={Date.parse(article.publish_at || article.modified) / 1000}
          locale={locale}
        />
        {article.link && (
          <>
            {' · '}
            <a href={article.link} className="text-cdcf-navy hover:underline">
              {view}
            </a>
          </>
        )}
      </p>
    </li>
  )
}
