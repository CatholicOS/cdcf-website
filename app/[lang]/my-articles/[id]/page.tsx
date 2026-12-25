import { notFound, redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { auth } from '@/lib/auth'
import type { MyArticleFull } from '@/lib/my-articles'
import { fetchMyArticle } from '@/lib/my-articles-api'
import { ReviewApiError } from '@/lib/review-api'
import { parseId } from '@/lib/review-route'
import { Link } from '@/src/i18n/navigation'
import { ArticleEditor } from '@/components/articles/ArticleEditor'
import { ReviewNotice } from '@/components/review/ReviewNotice'
import { SignInAgain } from '@/components/review/SignInAgain'

export const metadata = { robots: { index: false, follow: false } }

/** Write one of the signed-in author's own articles. */
export default async function MyArticlePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const id = parseId((await params).id)
  if (id === null) notFound()
  const session = await auth()
  if (!session?.user) redirect('/api/auth/signin')
  const t = await getTranslations('MyArticles')

  let article: MyArticleFull
  try {
    article = await fetchMyArticle(session, id)
  } catch (err) {
    if (!(err instanceof ReviewApiError)) throw err
    if (err.status === 404) notFound()
    if (err.status === 401) {
      return (
        <ReviewNotice
          title={t('title')}
          message={t('expired')}
          action={<SignInAgain />}
        />
      )
    }
    if (err.status === 403 || err.code === 'edit_in_wordpress') {
      return (
        <ReviewNotice
          title={t('title')}
          message={err.status === 403 ? t('notWriter') : t('inWordPress')}
        />
      )
    }
    throw err
  }

  return (
    <main className="cdcf-section">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <Link
            href="/my-articles"
            className="text-sm text-cdcf-navy hover:underline"
          >
            ← {t('title')}
          </Link>
          <h1 className="cdcf-heading text-2xl">{t('edit')}</h1>
        </header>
        <ArticleEditor key={article.id} initial={article} />
      </div>
    </main>
  )
}
