'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import clsx from 'clsx'
import {
  disablePush,
  enablePush,
  PUSH_CHANGED_EVENT,
  pushResumable,
  pushState,
  type PushState,
} from '@/lib/push-client'

/**
 * Per-device switch for phone notifications, at the bottom of the bell.
 * Hidden when the server has no push keys configured, unless
 * `explainDisabled` (the settings page), which says so instead.
 */
export function PushToggle({
  userKey,
  explainDisabled = false,
}: {
  userKey?: string
  explainDisabled?: boolean
}) {
  const t = useTranslations('Review.inbox')
  const locale = useLocale()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  // Turned on here by this member, then turned off by signing out.
  const [resumable, setResumable] = useState(false)
  const labelId = useId()
  // Only the newest read may set the state; a tap makes every read older.
  const reads = useRef(0)

  useEffect(() => {
    let live = true
    const read = () => {
      const mine = ++reads.current
      const current = () => live && mine === reads.current
      void pushState().then((s) => {
        if (current()) setState(s)
      })
      void pushResumable(userKey).then((r) => {
        if (current()) setResumable(r)
      })
    }
    read()
    // Subscribed again without a tap (signed in again) while open.
    window.addEventListener(PUSH_CHANGED_EVENT, read)
    return () => {
      live = false
      window.removeEventListener(PUSH_CHANGED_EVENT, read)
    }
  }, [userKey])

  if (state === null || (state === 'disabled' && !explainDisabled)) return null

  const hint =
    state === 'disabled'
      ? t('pushOff')
      : state === 'unsupported'
        ? t('pushUnsupported')
        : state === 'denied'
          ? t('pushDenied')
          : null

  const flip = async () => {
    reads.current += 1
    setBusy(true)
    setResumable(false)
    try {
      const next =
        state === 'on' ? await disablePush() : await enablePush(locale, userKey)
      setState(next)
      // Still off after a tap: the hint applies again if it did before.
      if (next === 'off') setResumable(await pushResumable(userKey))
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
