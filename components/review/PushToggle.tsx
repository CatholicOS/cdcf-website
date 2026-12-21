'use client'

import { useEffect, useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import clsx from 'clsx'
import {
  disablePush,
  enablePush,
  pushResumable,
  pushState,
  type PushState,
} from '@/lib/push-client'

/**
 * Per-device switch for phone notifications, at the bottom of the bell.
 * Hidden when the server has no push keys configured.
 */
export function PushToggle({ userKey }: { userKey?: string }) {
  const t = useTranslations('Review.inbox')
  const locale = useLocale()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  // Turned on here by this member, then turned off by signing out.
  const [resumable, setResumable] = useState(false)
  const labelId = useId()

  useEffect(() => {
    let live = true
    void pushState().then((s) => {
      if (live) setState(s)
    })
    void pushResumable(userKey).then((r) => {
      if (live) setResumable(r)
    })
    return () => {
      live = false
    }
  }, [userKey])

  if (state === null || state === 'disabled') return null

  const hint =
    state === 'unsupported'
      ? t('pushUnsupported')
      : state === 'denied'
        ? t('pushDenied')
        : null

  const flip = async () => {
    setBusy(true)
    setResumable(false)
    try {
      setState(
        state === 'on' ? await disablePush() : await enablePush(locale, userKey)
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border-t border-gray-100 px-4 py-2">
      {hint ? (
        <p className="text-xs text-gray-500">{hint}</p>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span id={labelId} className="text-sm text-gray-700">
            {t('pushLabel')}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={state === 'on'}
            aria-labelledby={labelId}
            disabled={busy}
            onClick={() => void flip()}
            className={clsx(
              'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
              state === 'on' ? 'bg-cdcf-navy' : 'bg-gray-300'
            )}
          >
            <span
              aria-hidden="true"
              className={clsx(
                'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                state === 'on' ? 'translate-x-4' : 'translate-x-0.5'
              )}
            />
          </button>
        </div>
      )}
      {!hint && state === 'off' && resumable && (
        <p className="mt-1 text-xs text-gray-500">{t('pushResume')}</p>
      )}
    </div>
  )
}
