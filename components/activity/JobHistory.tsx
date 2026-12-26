import { useTranslations } from 'next-intl'
import { Link } from '@/src/i18n/navigation'
import { jobName } from '@/lib/activity'
import { LocalTime } from './LocalTime'
import type {
  HistoryEntry,
  JobHistoryPage,
  JobHistoryQuery,
} from '@/lib/activity'

const TYPE_KEYS = [
  'post',
  'event',
  'page',
  'team_member',
  'project',
  'attachment',
] as const

/** The page address with the filters kept and `page` set. */
function pageHref(query: JobHistoryQuery, page: number): string {
  const params = new URLSearchParams()
  if (query.type) params.set('type', query.type)
  if (query.status) params.set('status', query.status)
  if (page > 1) params.set('page', String(page))
  const qs = params.toString()
  return qs ? `/activity?${qs}` : '/activity'
}

/**
 * The finished jobs of the queue, one row per translation batch or other
 * job, with filters and newer/older links. Rendered by the administrators'
 * `/activity` page, which passes it the data.
 */
export function JobHistory({
  history,
  query,
  locale,
}: {
  history: JobHistoryPage
  query: JobHistoryQuery
  locale: string
}) {
  const t = useTranslations('Activity.history')
  const time = (seconds: number) => ({
    time: () => <LocalTime seconds={seconds} locale={locale} />,
  })
  const page = history.page

  const typeLabel = (postType: string) =>
    t(
      `types.${(TYPE_KEYS as readonly string[]).includes(postType) ? postType : 'other'}` as 'types.other'
    )
  const jobLabel = (jobType: string) =>
    t.has(`jobTypes.${jobType}`)
      ? t(`jobTypes.${jobType}` as 'jobTypes.cdcf_review_email')
      : jobName(jobType)

  const duration = (entry: HistoryEntry) => {
    if (!entry.queuedAt || !entry.finishedAt) return null
    const total = Math.max(0, entry.finishedAt - entry.queuedAt)
    return t('duration', {
      minutes: Math.floor(total / 60),
      seconds: total % 60,
    })
  }

  return (
    <div className="space-y-6">
      <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
        <select
          name="type"
          defaultValue={query.type ?? ''}
          aria-label={t('allTypes')}
          className="rounded-md border border-gray-300 px-2 py-1"
        >
          <option value="">{t('allTypes')}</option>
          {history.types.map((type) => (
            <option key={type} value={type}>
              {jobLabel(type)}
            </option>
          ))}
        </select>
        <select
          name="status"
          defaultValue={query.status ?? ''}
          aria-label={t('allStates')}
          className="rounded-md border border-gray-300 px-2 py-1"
        >
          <option value="">{t('allStates')}</option>
          <option value="completed">{t('completed')}</option>
          <option value="failed">{t('failed')}</option>
        </select>
        <button type="submit" className="cdcf-btn-primary">
          {t('filter')}
        </button>
      </form>

      {history.entries.length === 0 ? (
        <p className="text-gray-500">{t('empty')}</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
          {history.entries.map((entry, i) => {
            const failed = entry.status === 'failed'
            const took = duration(entry)
            return (
              <li
                key={
                  entry.kind === 'job'
                    ? `j${entry.jobId}`
                    : `t${entry.originalId}-${entry.queuedAt}-${i}`
                }
                className="space-y-1 px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={failed ? 'text-red-700' : 'text-green-700'}
                    aria-hidden="true"
                  >
                    {failed ? '✗' : '✓'}
                  </span>
                  <span className="sr-only">
                    {failed ? t('failed') : t('completed')}
                  </span>
                  {entry.kind === 'translation' ? (
                    <>
                      <span className="text-gray-500">
                        {typeLabel(entry.postType)}
                      </span>
                      {entry.exists && entry.link ? (
                        <a
                          href={entry.link}
                          className="font-medium text-cdcf-navy hover:underline"
                        >
                          {entry.title}
                        </a>
                      ) : (
                        <span className="italic text-gray-500">
                          {t('deleted')}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="font-medium">
                      {jobLabel(entry.jobType)}
                    </span>
                  )}
                </div>
                {entry.kind === 'translation' && (
                  <p className="flex flex-wrap gap-x-3 gap-y-1">
                    {entry.languages.map((l) => (
                      <span key={l.lang}>
                        <span className="font-mono">{l.lang}</span>{' '}
                        {l.status === 'failed' ? (
                          <>
                            <span className="text-red-700" aria-hidden="true">
                              ✗
                            </span>
                            <span className="sr-only">{t('failed')}</span>
                            {l.error && (
                              <span className="text-gray-600"> {l.error}</span>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="text-green-700" aria-hidden="true">
                              ✓
                            </span>
                            <span className="sr-only">{t('completed')}</span>
                          </>
                        )}
                      </span>
                    ))}
                  </p>
                )}
                {entry.kind === 'job' && failed && entry.error && (
                  <p className="text-red-700">{entry.error}</p>
                )}
                <p className="text-xs text-gray-500">
                  {entry.queuedAt > 0 && (
                    <>{t.rich('queued', time(entry.queuedAt))} · </>
                  )}
                  {entry.finishedAt > 0 &&
                    t.rich('finished', time(entry.finishedAt))}
                  {took && ` · ${took}`}
                </p>
              </li>
            )
          })}
        </ul>
      )}

      {(page > 1 || history.hasMore) && (
        <nav className="flex justify-between text-sm">
          {page > 1 ? (
            <Link
              href={pageHref(query, page - 1)}
              className="text-cdcf-navy hover:underline"
            >
              ← {t('newer')}
            </Link>
          ) : (
            <span />
          )}
          {history.hasMore && page < 100 && (
            <Link
              href={pageHref(query, page + 1)}
              className="text-cdcf-navy hover:underline"
            >
              {t('older')} →
            </Link>
          )}
        </nav>
      )}
    </div>
  )
}
