'use client'

import { useId, useState } from 'react'
import { useEditorTexts } from '@/components/articles/EditorKind'
import { toLocalInput } from '@/lib/my-articles'

export interface PublishChoice {
  action: 'publish' | 'schedule'
  publish_at: string
  translate: boolean
}

/** WordPress publishes at once what is due within a minute; leave a margin. */
const MIN_AHEAD_MS = 3 * 60 * 1000

/** Tomorrow at nine, in the author's time zone. */
function tomorrowMorning(): Date {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(9, 0, 0, 0)
  return date
}

/**
 * The last step before an article goes public: now or at a chosen time, and
 * with or without its translations. Contributors submit for review instead.
 */
export function PublishPanel({
  canPublish,
  scheduledAt,
  translate: initialTranslate,
  note,
  busy,
  onConfirm,
  onCancel,
}: {
  canPublish: boolean
  /** ISO 8601 when already scheduled, otherwise ''. */
  scheduledAt: string
  translate: boolean
  /** A reminder about this one. */
  note?: string
  busy: boolean
  onConfirm: (choice: PublishChoice) => void
  onCancel: () => void
}) {
  const t = useEditorTexts()
  const id = useId()
  const [later, setLater] = useState(scheduledAt !== '')
  const [first] = useState(() =>
    toLocalInput(scheduledAt ? new Date(scheduledAt) : tomorrowMorning())
  )
  const [when, setWhen] = useState(first)
  const [translate, setTranslate] = useState(initialTranslate)
  const [badDate, setBadDate] = useState(false)

  const confirm = () => {
    if (!later) {
      onConfirm({ action: 'publish', publish_at: '', translate })
      return
    }
    // Left as it was, it stays the same instant: when the clocks go back, the
    // same local time comes twice.
    const at = new Date(scheduledAt && when === first ? scheduledAt : when)
    if (!(at.getTime() >= Date.now() + MIN_AHEAD_MS)) {
      setBadDate(true)
      return
    }
    onConfirm({ action: 'schedule', publish_at: at.toISOString(), translate })
  }

  return (
    <fieldset
      aria-labelledby={`${id}-title`}
      className="min-w-0 space-y-4 rounded-md border border-cdcf-navy bg-gray-50 p-4 text-sm"
    >
      <h2 id={`${id}-title`} className="text-base font-semibold text-gray-900">
        {canPublish ? t('publishTitle') : t('submitTitle')}
      </h2>
      {canPublish ? (
        <>
          <fieldset className="space-y-2" disabled={busy}>
            <legend className="sr-only">{t('publishTitle')}</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name={`${id}-when`}
                checked={!later}
                onChange={() => setLater(false)}
              />
              {t('publishNow')}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name={`${id}-when`}
                checked={later}
                onChange={() => setLater(true)}
              />
              {t('publishLater')}
            </label>
            {later && (
              <div className="pl-6">
                <label htmlFor={`${id}-at`} className="sr-only">
                  {t('publishAt')}
                </label>
                <input
                  id={`${id}-at`}
                  type="datetime-local"
                  value={when}
                  onChange={(e) => {
                    setWhen(e.target.value)
                    setBadDate(false)
                  }}
                  aria-describedby={`${id}-zone`}
                  className="rounded-md border border-gray-300 bg-white px-3 py-2"
                />
                <p id={`${id}-zone`} className="mt-1 text-xs text-gray-500">
                  {t('timeZone', {
                    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  })}
                </p>
                {badDate && (
                  <p role="alert" className="mt-1 text-red-700">
                    {t('errors.date')}
                  </p>
                )}
              </div>
            )}
          </fieldset>
          <p className="text-gray-700">{t('publishNotice')}</p>
        </>
      ) : (
        <p className="text-gray-700">{t('submitNotice')}</p>
      )}
      {note && <p className="text-gray-700">{note}</p>}
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={translate}
          disabled={busy}
          onChange={(e) => setTranslate(e.target.checked)}
          className="mt-0.5 h-4 w-4"
        />
        {t('translate')}
      </label>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className="cdcf-btn-primary text-sm disabled:opacity-50"
        >
          {!canPublish
            ? t('submitConfirm')
            : later
              ? t('scheduleConfirm')
              : t('publishConfirm')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-3 py-2 text-gray-700 hover:underline"
        >
          {t('cancel')}
        </button>
      </div>
    </fieldset>
  )
}
