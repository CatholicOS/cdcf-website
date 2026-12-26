import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { auth } from '@/lib/auth'
import type { MyArticleList } from '@/lib/my-articles'
import { fetchMyArticles } from '@/lib/my-articles-api'
import { ReviewApiError } from '@/lib/review-api'
import { ItemList } from '@/components/articles/ItemList'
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
        <ItemList
          kind={{ list: '/my-articles', pages: 'MyArticles' }}
          items={list.articles}
          page={page}
          hasMore={list.has_more}
          empty={t('empty')}
        />
      </div>
    </main>
  )
}
