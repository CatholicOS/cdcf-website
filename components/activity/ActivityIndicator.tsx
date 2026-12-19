'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LanguageIcon } from '@heroicons/react/24/outline'
import clsx from 'clsx'
import type { ActivityRole, ActivitySnapshot } from '@/lib/activity'
import { runningCount, useActivity } from '@/lib/activity-client'
import { ActivityPanel } from './ActivityPanel'

const SEEN_KEY = 'cdcf:activity-seen'
/** How often the open panel re-checks for stalled steps. */
const TICK_MS = 30_000

/** One key per failure, so that a later failure of the same post is new. */
function failureKeys(snapshot: ActivitySnapshot | null): string[] {
  if (!snapshot) return []
  const languages = snapshot.items.flatMap((i) =>
    i.languages
      .filter((l) => l.status === 'failed')
      .map((l) => `t:${l.postId}:${l.attempt}:${l.stepAt}`)
  )
  const jobs = snapshot.jobs
    .filter((j) => j.status === 'failed')
    .map((j) => `j:${j.jobId}`)
  return [...languages, ...jobs]
}

function readSeen(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

const nowSeconds = () => Math.floor(Date.now() / 1000)

/**
 * Navbar indicator of the signed-in user's translations (and, for
 * administrators, queue jobs): grey when quiet, a pulsing dot while
 * something runs, a red dot after a failure until the panel is opened.
 * Renders nothing for users with nothing to see. `onRole` hears the
 * user's role once known, so that the header can decide on the bell
 * without asking for it again.
 */
export function ActivityIndicator({
  onRole,
}: {
  onRole?: (role: ActivityRole | null) => void
} = {}) {
  const t = useTranslations('Activity')
  const { role, snapshot, retry } = useActivity()
  useEffect(() => {
    onRole?.(role)
  }, [role, onRole])
  const [open, setOpen] = useState(false)
  // Read lazily: nothing renders before the first snapshot, which arrives
  // after hydration, so the server's empty list never reaches the markup.
  const [seen, setSeen] = useState<string[]>(() =>
    typeof window === 'undefined' ? [] : readSeen()
  )
  const [now, setNow] = useState(nowSeconds)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const panelId = useId()

  const failures = useMemo(() => failureKeys(snapshot), [snapshot])
  const latestFailures = useRef(failures)
  useEffect(() => {
    latestFailures.current = failures
  }, [failures])
  // Failures shown while the panel is open count as seen: they are marked
  // when it opens and again when it closes.
  const unseen = !open && failures.some((key) => !seen.includes(key))
  const running = runningCount(snapshot)

  const markSeen = useCallback(() => {
    const keys = latestFailures.current
    setSeen(keys)
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(keys))
    } catch {
      // Private mode or full: the red dot comes back on the next page.
    }
  }, [])

  const openPanel = () => {
    markSeen()
    setNow(nowSeconds())
    setOpen(true)
  }

  const close = useCallback(
    (returnFocus = false) => {
      markSeen()
      setOpen(false)
      if (returnFocus) button.current?.focus()
    },
    [markSeen]
  )

  useEffect(() => {
    if (!open) return
    panel.current?.focus()
    const timer = setInterval(() => setNow(nowSeconds()), TICK_MS)
    return () => clearInterval(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointer = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true)
    }
    const onFocusOut = (e: FocusEvent) => {
      if (!root.current?.contains(e.relatedTarget as Node | null)) close()
    }
    const el = root.current
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    el?.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
      el?.removeEventListener('focusout', onFocusOut)
    }
  }, [open, close])

  if (!snapshot || role === null || role === 'none') return null

  const label = unseen
    ? t('labelFailed')
    : running > 0
      ? t('labelRunning', { count: running })
      : t('title')

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        aria-label={label}
        onClick={() => (open ? close() : openPanel())}
        className={clsx(
          'relative inline-flex items-center rounded-md p-2 transition-colors hover:bg-gray-100 hover:text-cdcf-navy',
          running > 0 || unseen ? 'text-gray-700' : 'text-gray-400'
        )}
      >
        <LanguageIcon className="h-5 w-5" aria-hidden="true" />
        {unseen ? (
          <span
            aria-hidden="true"
            data-activity-dot="failed"
            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-600"
          />
        ) : running > 0 ? (
          <span
            aria-hidden="true"
            data-activity-dot="running"
            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-cdcf-gold motion-safe:animate-pulse"
          />
        ) : null}
      </button>
      {open && (
        // Same placement as the bell's panel: full width under the header
        // on small screens, anchored to the button from sm up.
        <section
          ref={panel}
          id={panelId}
          tabIndex={-1}
          aria-label={t('title')}
          className="fixed inset-x-4 top-16 z-50 mt-1 rounded-md border border-gray-200 bg-white shadow-lg focus:outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:w-96"
        >
          <ActivityPanel snapshot={snapshot} now={now} retry={retry} />
        </section>
      )}
    </div>
  )
}
