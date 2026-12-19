'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ActivityEvent,
  ActivityLanguage,
  ActivityRole,
  ActivitySnapshot,
  LanguageStatus,
} from '@/lib/activity'

/** Fallback cadence while the stream is down: snapshot and stream retry. */
export const ACTIVITY_POLL_MS = 60_000
/**
 * While the stream is open the snapshot is read again this often (tab
 * visible only): publishing is best effort, so an event can be lost.
 */
export const ACTIVITY_RESYNC_MS = 5 * 60_000
/** Events for an item the snapshot lacks are batched into one refetch. */
export const REFETCH_DEBOUNCE_MS = 1_000
/** Fired on `window` for each notice event; `detail` is the NoticeEvent. */
export const NOTICE_EVENT = 'cdcf:notice'

const RUNNING: LanguageStatus[] = ['enqueued', 'processing', 'retrying']

/** Languages and jobs still waiting or under way. */
export function runningCount(snapshot: ActivitySnapshot | null): number {
  if (!snapshot) return 0
  const languages = snapshot.items
    .flatMap((i) => i.languages)
    .filter((l) => RUNNING.includes(l.status)).length
  const jobs = snapshot.jobs.filter(
    (j) => j.status === 'queued' || j.status === 'processing'
  ).length
  return languages + jobs
}

/**
 * Apply one stream event to a snapshot, without changing it. `refetch` asks
 * for a fresh snapshot: the event concerns an item the snapshot lacks (and
 * events carry no title), or a failure whose finality only WordPress knows.
 */
export function applyActivityEvent(
  snapshot: ActivitySnapshot,
  event: ActivityEvent
): { snapshot: ActivitySnapshot; refetch: boolean } {
  switch (event.type) {
    case 'translation': {
      const at = snapshot.items.findIndex(
        (i) => i.originalId === event.originalId
      )
      if (at === -1) return { snapshot, refetch: true }
      const item = snapshot.items[at]
      const index = item.languages.findIndex(
        (l) => l.postId === event.postId || l.lang === event.lang
      )
      const before = index === -1 ? null : item.languages[index]
      // A completed language moves when it is queued again or makes a newer
      // step; anything else about it predates the completion, published
      // while WordPress read the snapshot that already holds it.
      if (
        before?.status === 'completed' &&
        event.status !== 'enqueued' &&
        event.stepAt <= before.stepAt
      ) {
        // A failure is read again: one that came before the first step
        // carries no step time, yet may be newer than the completion.
        return { snapshot, refetch: event.status === 'failed' }
      }
      // A failure of a language under way is retried automatically; the
      // final failure arrives as a `translation_failed` notice.
      const status: LanguageStatus =
        event.status === 'failed' && before && RUNNING.includes(before.status)
          ? 'retrying'
          : event.status
      const next: ActivityLanguage = {
        lang: event.lang,
        postId: event.postId,
        status,
        step: event.step,
        steps: event.steps,
        stepAt: event.stepAt,
        attempt: event.attempt,
        error: event.error,
      }
      const languages =
        index === -1
          ? [...item.languages, next]
          : item.languages.map((l, i) => (i === index ? next : l))
      const items = snapshot.items.map((it, i) =>
        i === at ? { ...item, languages } : it
      )
      return {
        snapshot: { ...snapshot, items },
        refetch: event.status === 'failed',
      }
    }
    case 'notice': {
      if (event.kind !== 'translation_failed')
        return { snapshot, refetch: false }
      // Without the language, WordPress knows which one gave up.
      if (!event.lang) return { snapshot, refetch: true }
      const items = snapshot.items.map((item) =>
        item.originalId !== event.postId
          ? item
          : {
              ...item,
              languages: item.languages.map((l) =>
                l.lang === event.lang && l.status === 'retrying'
                  ? { ...l, status: 'failed' as const }
                  : l
              ),
            }
      )
      return { snapshot: { ...snapshot, items }, refetch: false }
    }
    case 'job': {
      const rest = snapshot.jobs.filter((j) => j.jobId !== event.jobId)
      if (event.status === 'retried') {
        return { snapshot: { ...snapshot, jobs: rest }, refetch: false }
      }
      const known = snapshot.jobs.find((j) => j.jobId === event.jobId)
      // Older than the state it has (read into the snapshot after it).
      if (known && event.at < known.updatedAt) {
        return { snapshot, refetch: false }
      }
      const jobs = known
        ? snapshot.jobs.map((j) =>
            j === known
              ? { ...j, status: event.status, updatedAt: event.at }
              : j
          )
        : [
            {
              jobId: event.jobId,
              jobType: event.jobType,
              status: event.status,
              createdAt: event.at,
              updatedAt: event.at,
            },
            ...rest,
          ]
      return { snapshot: { ...snapshot, jobs }, refetch: false }
    }
    default:
      return { snapshot, refetch: false }
  }
}

function isSnapshot(d: unknown): d is ActivitySnapshot {
  const s = d as ActivitySnapshot
  return (
    !!s &&
    typeof s === 'object' &&
    typeof s.role === 'string' &&
    Array.isArray(s.items) &&
    Array.isArray(s.jobs)
  )
}

function parse(data: unknown): unknown {
  try {
    return JSON.parse(String(data))
  } catch {
    return null
  }
}

/** A snapshot without a usable `generatedAt` is older than every event. */
function withGeneratedAt(s: ActivitySnapshot): ActivitySnapshot {
  return { ...s, generatedAt: Number(s.generatedAt) || 0 }
}

async function fetchSnapshot(): Promise<ActivitySnapshot | null> {
  try {
    const res = await fetch('/api/activity', { cache: 'no-store' })
    if (!res.ok) return null
    const body: unknown = await res.json()
    return isSnapshot(body) ? withGeneratedAt(body) : null
  } catch {
    return null
  }
}

export interface ActivityState {
  /** null until the first snapshot. */
  role: ActivityRole | null
  snapshot: ActivitySnapshot | null
  /** Whether events arrive live from the stream. */
  live: boolean
  /** Queue one language again (administrators); rejects on failure. */
  retry: (postId: number) => Promise<void>
}

/**
 * The signed-in user's translation activity: the stream's snapshot, kept up
 * to date by its events. When the stream fails (503, network, Redis lost)
 * it is closed, the snapshot is fetched instead, and the stream is tried
 * again a minute later, and so on. Role `none` (the stream's 204) stops
 * everything.
 */
export function useActivity(): ActivityState {
  const [snapshot, setSnapshot] = useState<ActivitySnapshot | null>(null)
  const [live, setLive] = useState(false)
  const current = useRef<ActivitySnapshot | null>(null)

  const replace = useCallback((next: ActivitySnapshot) => {
    current.current = next
    setSnapshot(next)
  }, [])

  useEffect(() => {
    let stopped = false
    let source: EventSource | null = null
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let refetchTimer: ReturnType<typeof setTimeout> | null = null
    let resyncTimer: ReturnType<typeof setInterval> | null = null
    // Events received while a snapshot is being fetched: those newer than
    // it are applied to it again once it arrives.
    let received: ActivityEvent[] = []
    let fetching = 0

    const refresh = async (): Promise<ActivitySnapshot | null> => {
      const from = received.length
      fetching++
      const next = await fetchSnapshot()
      fetching--
      const since = received.slice(from)
      if (fetching === 0) received = []
      if (!next || isOlder(next)) return null
      return since
        .filter((event) => event.at >= next.generatedAt)
        .reduce((s, event) => applyActivityEvent(s, event).snapshot, next)
    }

    // Requests and the stream overlap: a snapshot read before the one shown
    // is older, and is dropped.
    const isOlder = (next: ActivitySnapshot) => {
      const shown = current.current
      return (
        !!shown && next.generatedAt > 0 && next.generatedAt < shown.generatedAt
      )
    }
    const take = (next: ActivitySnapshot) => {
      if (isOlder(next)) return
      replace(next)
      if (next.role === 'none') stop()
    }
    const stop = () => {
      stopped = true
      source?.close()
      source = null
      if (retryTimer) clearTimeout(retryTimer)
      if (refetchTimer) clearTimeout(refetchTimer)
      if (resyncTimer) clearInterval(resyncTimer)
      resyncTimer = null
    }

    const refetchSoon = () => {
      if (refetchTimer) return
      refetchTimer = setTimeout(async () => {
        refetchTimer = null
        const next = await refresh()
        if (!stopped && next) take(next)
      }, REFETCH_DEBOUNCE_MS)
    }

    const fallBack = async () => {
      const next = await refresh()
      if (stopped) return
      if (next) take(next)
      if (stopped) return
      retryTimer = setTimeout(connect, ACTIVITY_POLL_MS)
    }

    const connect = () => {
      retryTimer = null
      if (stopped) return
      if (typeof EventSource === 'undefined') return void fallBack()
      const es = new EventSource('/api/activity/stream')
      source = es
      es.addEventListener('snapshot', (e) => {
        const next = parse((e as MessageEvent).data)
        if (!isSnapshot(next)) return
        take(withGeneratedAt(next))
        if (!stopped) setLive(true)
      })
      es.onmessage = (e) => {
        const event = parse(e.data) as ActivityEvent | null
        if (!event || typeof event !== 'object') return
        if (fetching > 0) received.push(event)
        if (event.type === 'notice') {
          window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: event }))
        }
        const base = current.current
        if (!base) return
        // An event older than the snapshot shown is already reflected in
        // it (notices among them, which the stream passes on for the bell
        // above); applied again it could undo newer state.
        if (base.generatedAt > 0 && event.at < base.generatedAt) return
        const result = applyActivityEvent(base, event)
        if (result.snapshot !== base) replace(result.snapshot)
        if (result.refetch) refetchSoon()
      }
      es.onerror = () => {
        // Also a 204 (role none) or a 503: fall back and find out which.
        es.close()
        if (source === es) source = null
        setLive(false)
        if (!stopped) void fallBack()
      }
    }

    // Only while the stream is open: the fallback polls on its own.
    resyncTimer = setInterval(() => {
      if (!source || document.visibilityState !== 'visible') return
      void refresh().then((next) => {
        if (!stopped && next) take(next)
      })
    }, ACTIVITY_RESYNC_MS)

    connect()
    return stop
  }, [replace])

  const retry = useCallback(
    async (postId: number) => {
      const stateOf = (s: ActivitySnapshot | null) =>
        JSON.stringify(
          (s?.items ?? []).flatMap((item) =>
            item.languages
              .filter((l) => l.postId === postId)
              .map((l) => [
                l.status,
                l.step,
                l.steps,
                l.stepAt,
                l.attempt,
                l.error,
              ])
          )
        )
      const before = stateOf(current.current)
      // WordPress refuses the retry if the language has since moved to
      // another original than the one it is shown under.
      const originalId = current.current?.items.find((item) =>
        item.languages.some((l) => l.postId === postId)
      )?.originalId
      if (!originalId) throw new Error('retry_failed_unknown')
      const res = await fetch('/api/activity/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ post_id: postId, original_id: originalId }),
        cache: 'no-store',
      })
      // WordPress answers 2xx only once the language is queued again, and
      // refuses with an error status otherwise.
      if (!res.ok) throw new Error(`retry_failed_${res.status}`)
      const base = current.current
      if (!base) return
      // A language the stream moved on while WordPress answered keeps that
      // newer state; the same state delivered again does not count.
      if (stateOf(base) !== before) return
      replace({
        ...base,
        items: base.items.map((item) => ({
          ...item,
          languages: item.languages.map((l) =>
            l.postId === postId
              ? { ...l, status: 'enqueued', step: 0, error: '' }
              : l
          ),
        })),
      })
    },
    [replace]
  )

  return { role: snapshot?.role ?? null, snapshot, live, retry }
}
