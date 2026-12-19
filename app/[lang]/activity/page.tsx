import { redirect } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import type { Session } from 'next-auth'
import { auth } from '@/lib/auth'
import { fetchJobHistory } from '@/lib/activity-api'
import type { JobHistoryPage, JobHistoryQuery } from '@/lib/activity'
import { ReviewApiError } from '@/lib/review-api'
import { JobHistory } from '@/components/activity/JobHistory'
import { ReviewNotice } from '@/components/review/ReviewNotice'
import { SignInAgain } from '@/components/review/SignInAgain'

const MAX_PAGE = 100

export const metadata = { robots: { index: false, follow: false } }

/** The queue's finished jobs, for administrators. */
export default async function ActivityPage({
  searchParams,
}: {
  params: Promise<{ lang: string }>
  searchParams: Promise<
    Record<'type' | 'status' | 'page', string | string[] | undefined>
  >
}) {
  const session = await auth()
  if (!session?.user) {
    redirect('/api/auth/signin')
  }
  const t = await getTranslations('Activity.history')
  const tr = await getTranslations('Review')
  const locale = await getLocale()
  const raw = await searchParams
  const first = (v: string | string[] | undefined) =>
    Array.isArray(v) ? v[0] : v
  const params = {
    type: first(raw.type),
    status: first(raw.status),
    page: first(raw.page),
  }
  const query: JobHistoryQuery = {
    type: params.type || undefined,
    status:
      params.status === 'completed' || params.status === 'failed'
        ? params.status
        : undefined,
    page: Math.min(
      MAX_PAGE,
      Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1)
    ),
  }

  const loaded = await loadHistory(session, query)
  if (loaded.kind === 'notice') {
    return (
      <ReviewNotice
        title={t('title')}
        message={
          loaded.status === 401 ? tr('errors.sessionExpired') : t('notAdmin')
        }
        action={loaded.status === 401 ? <SignInAgain /> : undefined}
      />
    )
  }

  return (
    <main className="cdcf-section">
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="cdcf-heading text-3xl">{t('title')}</h1>
        <JobHistory history={loaded.history} query={query} locale={locale} />
      </div>
    </main>
  )
}

type HistoryLoad =
  | { kind: 'ok'; history: JobHistoryPage }
  | { kind: 'notice'; status: 401 | 403 }

// Data loading stays outside the component body so no JSX is built inside
// try/catch (react-hooks/error-boundaries).
async function loadHistory(
  session: Session,
  query: JobHistoryQuery
): Promise<HistoryLoad> {
  try {
    return { kind: 'ok', history: await fetchJobHistory(session, query) }
  } catch (err) {
    if (
      err instanceof ReviewApiError &&
      (err.status === 401 || err.status === 403)
    ) {
      return { kind: 'notice', status: err.status }
    }
    throw err
  }
}
