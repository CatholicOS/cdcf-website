/**
 * Shared types and pure helpers for the translation-activity indicator and
 * its bell notices. No server imports: the browser uses these too.
 */

export type ActivityRole = 'admin' | 'editor' | 'owner' | 'none'

export interface ActivityScope {
  role: ActivityRole
  userId: number
}

export type TranslationStatus =
  'enqueued' | 'processing' | 'completed' | 'failed'

/** A language row of the snapshot may also be `retrying`. */
export type LanguageStatus = TranslationStatus | 'retrying'

export type JobStatus =
  'queued' | 'processing' | 'completed' | 'failed' | 'retried'

export interface TranslationEvent {
  type: 'translation'
  at: number
  postId: number
  originalId: number
  postType: string
  lang: string
  status: TranslationStatus
  step: number
  steps: number
  stepAt: number
  attempt: number
  error: string
  ownerIds: number[]
}

export interface NoticeEvent {
  type: 'notice'
  at: number
  kind: 'translation_failed' | 'translation_complete'
  postId: number
  postType: string
  /** The language that failed, on a failure; '' when WordPress did not say. */
  lang: string
  recipientIds: number[]
}

export interface JobEvent {
  type: 'job'
  at: number
  jobId: string
  jobType: string
  status: JobStatus
}

export type ActivityEvent = TranslationEvent | NoticeEvent | JobEvent

export interface ActivityLanguage {
  lang: string
  postId: number
  status: LanguageStatus
  step: number
  steps: number
  stepAt: number
  attempt: number
  error: string
}

export interface ActivityItem {
  originalId: number
  postType: string
  title: string
  link: string
  roundStartedAt: number
  languages: ActivityLanguage[]
}

export interface ActivityJob {
  jobId: string
  jobType: string
  status: JobStatus
  createdAt: number
  updatedAt: number
}

export interface ActivitySnapshot {
  role: ActivityRole
  userId: number
  /**
   * When WordPress began reading it, in seconds with a fraction, on the
   * same clock as events' `at`: an event with an earlier `at` is already
   * reflected in it. 0 when WordPress did not say.
   */
  generatedAt: number
  items: ActivityItem[]
  jobs: ActivityJob[]
}

export interface HistoryLanguage {
  lang: string
  postId: number
  status: string
  finishedAt: number
  error: string
}

export type HistoryEntry =
  | {
      kind: 'translation'
      originalId: number
      postType: string
      title: string
      link: string
      exists: boolean
      status: 'completed' | 'failed'
      queuedAt: number
      finishedAt: number
      languages: HistoryLanguage[]
    }
  | {
      kind: 'job'
      jobId: string
      jobType: string
      status: string
      attempts: number
      queuedAt: number
      finishedAt: number
      error: string
    }

export interface JobHistoryPage {
  entries: HistoryEntry[]
  page: number
  hasMore: boolean
  types: string[]
}

export interface JobHistoryQuery {
  type?: string
  status?: 'completed' | 'failed'
  page?: number
}

/** No progress for longer than this many seconds counts as stalled. */
/** `cdcf_review_email` → "Cdcf review email". */
export function jobName(type: string): string {
  const words = type.replace(/[_-]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : type
}

export const STALL_SECONDS = 600

export function isStalled(stepAt: number, now: number): boolean {
  return now - stepAt > STALL_SECONDS
}

/** Whether the user behind `scope` may be told about `event`. */
export function canSee(scope: ActivityScope, event: ActivityEvent): boolean {
  if (scope.role === 'admin') {
    return event.type !== 'notice' || event.recipientIds.includes(scope.userId)
  }
  if (scope.role === 'none') return false
  if (event.type === 'job') return false
  if (event.type === 'notice') return event.recipientIds.includes(scope.userId)
  if (scope.role === 'editor' && ['post', 'event'].includes(event.postType)) {
    return true
  }
  return event.ownerIds.includes(scope.userId)
}

/**
 * `event` as the user behind `scope` may receive it: a translation's error
 * text comes from the model or its provider, so only administrators get it.
 */
export function forViewer(
  scope: ActivityScope,
  event: ActivityEvent
): ActivityEvent {
  if (scope.role === 'admin' || event.type !== 'translation' || !event.error) {
    return event
  }
  return { ...event, error: '' }
}

/** One Server-Sent Events frame; JSON keeps any newline in a title escaped. */
export function sseFrame(
  id: number,
  event: ActivityEvent | ActivitySnapshot,
  name?: 'snapshot'
): string {
  return `id: ${id}\n${name ? `event: ${name}\n` : ''}data: ${JSON.stringify(event)}\n\n`
}

/** Map an event as published to Redis (snake_case) to its camelCase form. */
export function parseActivityEvent(raw: unknown): ActivityEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  const at = Number(e.at) || 0
  const ids = (v: unknown): number[] =>
    Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : []
  switch (e.type) {
    case 'translation':
      return {
        type: 'translation',
        at,
        postId: Number(e.post_id),
        originalId: Number(e.original_id),
        postType: String(e.post_type ?? ''),
        lang: String(e.lang ?? ''),
        status: e.status as TranslationStatus,
        step: Number(e.step) || 0,
        steps: Number(e.steps) || 0,
        stepAt: Number(e.step_at) || 0,
        attempt: Number(e.attempt) || 0,
        error: String(e.error ?? ''),
        ownerIds: ids(e.owner_ids),
      }
    case 'notice':
      return {
        type: 'notice',
        at,
        kind: e.kind as NoticeEvent['kind'],
        postId: Number(e.post_id),
        postType: String(e.post_type ?? ''),
        lang: String(e.lang ?? ''),
        recipientIds: ids(e.recipient_ids),
      }
    case 'job':
      return {
        type: 'job',
        at,
        jobId: String(e.job_id ?? ''),
        jobType: String(e.job_type ?? ''),
        status: e.status as JobStatus,
      }
    default:
      return null
  }
}
