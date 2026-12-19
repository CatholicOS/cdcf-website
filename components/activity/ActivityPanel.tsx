'use client'

import { useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Link } from '@/src/i18n/navigation'
import {
  isStalled,
  type ActivityItem,
  type ActivityJob,
  type ActivityLanguage,
  type ActivitySnapshot,
} from '@/lib/activity'
import { runningCount } from '@/lib/activity-client'

/** A language whose translation no longer exists (WordPress sends id 0). */
const isMissing = (l: ActivityLanguage) => l.postId <= 0

/** Done for the count: completed, or made before statuses existed. */
const isDone = (l: ActivityLanguage) =>
  l.status === 'completed' ||
  ((l.status as string) === 'unknown' && !isMissing(l))

function useFormatters() {
  const locale = useLocale()
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([locale], { type: 'language' })
    } catch {
      names = null
    }
    const time = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
    })
    return {
      language: (code: string) => {
        try {
          return names?.of(code) ?? code
        } catch {
          return code
        }
      },
      time: (seconds: number) => time.format(new Date(seconds * 1000)),
    }
  }, [locale])
}

/** `cdcf_review_email` → "Cdcf review email". */
function jobName(type: string): string {
  const words = type.replace(/[_-]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : type
}

interface PanelProps {
  snapshot: ActivitySnapshot
  /** Unix seconds, for the stall check. */
  now: number
  retry: (postId: number) => Promise<void>
}

/** The contents of the activity panel: articles, languages and jobs. */
export function ActivityPanel({ snapshot, now, retry }: PanelProps) {
  const t = useTranslations('Activity')
  const running = runningCount(snapshot)
  const jobs = snapshot.role === 'admin' ? snapshot.jobs : []
  const empty = snapshot.items.length === 0 && jobs.length === 0
  return (
    <div>
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2">
        <span className="text-sm font-semibold text-gray-900">
          {t('title')}
        </span>
        {running > 0 && (
          <span className="inline-flex items-center gap-1.5 text-xs text-gray-600">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-cdcf-gold motion-safe:animate-pulse"
            />
            {t('running', { count: running })}
          </span>
        )}
      </div>
      {empty ? (
        <p className="px-4 py-3 text-sm text-gray-500">{t('empty')}</p>
      ) : (
        <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto">
          {snapshot.items.map((item) => (
            <ItemRow
              key={item.originalId}
              item={item}
              now={now}
              admin={snapshot.role === 'admin'}
              retry={retry}
            />
          ))}
          {jobs.map((job) => (
            <JobRow key={job.jobId} job={job} />
          ))}
        </ul>
      )}
      {snapshot.role === 'admin' && (
        <div className="border-t border-gray-100 px-4 py-2 text-sm">
          <Link
            href="/activity"
            className="font-medium text-cdcf-navy hover:underline"
          >
            {t('history.seeAll')}
          </Link>
        </div>
      )}
    </div>
  )
}

function ItemRow({
  item,
  now,
  admin,
  retry,
}: {
  item: ActivityItem
  now: number
  admin: boolean
  retry: PanelProps['retry']
}) {
  const t = useTranslations('Activity')
  const done = item.languages.filter(isDone).length
  const failed = item.languages.filter((l) => l.status === 'failed')
  return (
    <li className="px-4 py-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <a
          href={item.link}
          className="font-medium text-cdcf-navy hover:underline"
        >
          {item.title}
        </a>
        <span className="text-xs text-gray-500">
          {t('languagesDone', { done, total: item.languages.length })}
          {failed.length > 0 && (
            <span className="ml-1 text-red-700">
              {t('failedLanguages', {
                languages: failed.map((l) => l.lang).join(', '),
              })}
            </span>
          )}
        </span>
      </div>
      <ul className="mt-1 space-y-1">
        {item.languages.map((l) => (
          <LanguageChip
            key={l.postId || l.lang}
            language={l}
            now={now}
            admin={admin}
            retry={retry}
          />
        ))}
      </ul>
    </li>
  )
}

function LanguageChip({
  language: l,
  now,
  admin,
  retry,
}: {
  language: ActivityLanguage
  now: number
  admin: boolean
  retry: PanelProps['retry']
}) {
  const t = useTranslations('Activity')
  const format = useFormatters()
  const [pending, setPending] = useState(false)
  const [retryFailed, setRetryFailed] = useState(false)
  // Once the language moves on (queued again elsewhere, or by the stream),
  // the error of an earlier Retry no longer applies.
  const [shownStatus, setShownStatus] = useState(l.status)
  if (shownStatus !== l.status) {
    setShownStatus(l.status)
    setRetryFailed(false)
  }
  const name = format.language(l.lang)

  const onRetry = async () => {
    setPending(true)
    setRetryFailed(false)
    try {
      await retry(l.postId)
    } catch {
      setRetryFailed(true)
    } finally {
      setPending(false)
    }
  }

  const progressWidth = `${l.steps > 0 ? Math.min(100, (l.step / l.steps) * 100) : 0}%`
  let state: React.ReactNode
  switch (l.status) {
    case 'completed':
      state = <span className="text-green-700">✓</span>
      break
    case 'failed':
      state = (
        <span className="text-red-700">
          ✗ {l.error || t('failed')}
          {l.stepAt > 0 && (
            <span className="text-gray-500"> · {format.time(l.stepAt)}</span>
          )}
        </span>
      )
      break
    case 'retrying':
      state = (
        <span className="text-amber-700">
          {t('retrying')}
          {l.error && <span className="text-gray-500"> · {l.error}</span>}
        </span>
      )
      break
    case 'processing':
      state = (
        <span className="inline-flex items-center gap-1.5">
          <span
            role="progressbar"
            aria-label={t('progress', { step: l.step, steps: l.steps })}
            aria-valuemin={0}
            aria-valuemax={l.steps}
            aria-valuenow={l.step}
            className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-gray-200"
          >
            <span
              className="block h-full bg-cdcf-navy"
              style={{ width: progressWidth }}
            />
          </span>
          <span className="text-xs text-gray-600">
            {t('stepCount', { step: l.step, steps: l.steps })}
          </span>
          {l.stepAt > 0 && isStalled(l.stepAt, now) && (
            <span className="text-xs text-amber-700">
              {t('stalled', { minutes: Math.floor((now - l.stepAt) / 60) })}
            </span>
          )}
        </span>
      )
      break
    case 'enqueued':
      state = <span className="text-gray-500">{t('queued')}</span>
      break
    default:
      state = isMissing(l) ? (
        <span className="text-gray-500">—</span>
      ) : (
        <span className="text-green-700">✓</span>
      )
  }

  return (
    <li className="flex flex-wrap items-center gap-x-2 text-xs">
      <span className="min-w-16 text-gray-700">{name}</span>
      {state}
      {admin && l.status === 'failed' && (
        <button
          type="button"
          onClick={() => void onRetry()}
          disabled={pending}
          className={clsx(
            'ml-auto rounded border border-cdcf-navy px-2 py-0.5 text-cdcf-navy hover:bg-gray-50',
            'disabled:border-gray-300 disabled:text-gray-400'
          )}
        >
          {t('retry')}
        </button>
      )}
      {/* A rejection arriving after the language moved on is not shown. */}
      {retryFailed && l.status === 'failed' && (
        <span role="alert" className="w-full text-red-700">
          {t('retryFailed')}
        </span>
      )}
    </li>
  )
}

function JobRow({ job }: { job: ActivityJob }) {
  const t = useTranslations('Activity')
  const format = useFormatters()
  const status = job.status === 'retried' ? null : t(`job.${job.status}`)
  if (!status) return null
  return (
    <li className="px-4 py-2 text-xs text-gray-600">
      {jobName(job.jobType)} · {status}
      {job.updatedAt > 0 && ` · ${format.time(job.updatedAt)}`}
    </li>
  )
}
