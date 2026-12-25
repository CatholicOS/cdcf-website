import 'server-only'
import type { Session } from 'next-auth'
import { wpRequest } from '@/lib/review-api'
import type {
  NotificationChanges,
  NotificationSettings,
} from '@/lib/notification-settings'
import type {
  ActivityJob,
  ActivityLanguage,
  ActivityRole,
  ActivitySnapshot,
  HistoryEntry,
  JobHistoryPage,
  JobHistoryQuery,
} from '@/lib/activity'

interface WireSnapshot {
  role: ActivityRole
  user_id: number
  generated_at?: number
  items: {
    original_id: number
    post_type: string
    title: string
    link: string
    round_started_at: number
    languages: {
      lang: string
      post_id: number
      status: ActivityLanguage['status']
      step: number
      steps: number
      step_at: number
      attempt: number
      error: string
    }[]
  }[]
  jobs?: {
    job_id: string
    job_type: string
    status: ActivityJob['status']
    created_at: number
    updated_at: number
  }[]
}

export async function fetchActivity(
  session: Session | null,
  signal?: AbortSignal
): Promise<ActivitySnapshot> {
  const w = await wpRequest<WireSnapshot>(
    session,
    '/cdcf/v1/activity',
    signal ? { signal } : {}
  )
  return {
    role: w.role,
    userId: w.user_id,
    generatedAt: Number(w.generated_at) || 0,
    items: (w.items ?? []).map((i) => ({
      originalId: i.original_id,
      postType: i.post_type,
      title: i.title,
      link: i.link,
      roundStartedAt: i.round_started_at,
      languages: (i.languages ?? []).map((l) => ({
        lang: l.lang,
        postId: l.post_id,
        status: l.status,
        step: l.step,
        steps: l.steps,
        stepAt: l.step_at,
        attempt: l.attempt,
        error: l.error,
      })),
    })),
    jobs: (w.jobs ?? []).map((j) => ({
      jobId: j.job_id,
      jobType: j.job_type,
      status: j.status,
      createdAt: j.created_at,
      updatedAt: j.updated_at,
    })),
  }
}

export async function retryTranslation(
  session: Session | null,
  postId: number,
  originalId: number
): Promise<{ postId: number; queued: string }> {
  // `queued` is the language queued again; a refusal is an error status.
  const r = await wpRequest<{ post_id: number; queued: string }>(
    session,
    '/cdcf/v1/activity/retry',
    { method: 'POST', json: { post_id: postId, original_id: originalId } }
  )
  return { postId: r.post_id, queued: r.queued }
}

export interface Notification {
  id: number
  kind: string
  postId: number
  data: Record<string, unknown>
  /** WordPress GMT, `YYYY-MM-DD HH:MM:SS.uuuuuu`. */
  createdAt: string
  read: boolean
}

export interface NotificationPage {
  items: Notification[]
  unread: number
  hasMore: boolean
}

export async function fetchNotifications(
  session: Session | null,
  options: { page?: number; unread?: boolean } = {}
): Promise<NotificationPage> {
  const params = new URLSearchParams()
  if (options.page && options.page > 1) params.set('page', String(options.page))
  if (options.unread) params.set('unread', '1')
  const qs = params.toString()
  const r = await wpRequest<{
    items: {
      id: number
      kind: string
      post_id: number
      data: Record<string, unknown>
      created_at: string
      read: boolean
    }[]
    unread: number
    has_more: boolean
  }>(session, `/cdcf/v1/notifications${qs ? `?${qs}` : ''}`)
  return {
    items: r.items.map((n) => ({
      id: n.id,
      kind: n.kind,
      postId: n.post_id,
      data: n.data,
      createdAt: n.created_at,
      read: n.read,
    })),
    unread: r.unread,
    hasMore: r.has_more,
  }
}

export function fetchNotificationCount(
  session: Session | null
): Promise<{ unread: number }> {
  return wpRequest(session, '/cdcf/v1/notifications/count')
}

export function markNotificationsRead(
  session: Session | null,
  payload: { ids?: number[]; all?: boolean }
): Promise<{ unread: number }> {
  return wpRequest(session, '/cdcf/v1/notifications/read', {
    method: 'POST',
    json: payload,
  })
}

/** Remove notifications from the caller's own list. */
export function removeNotifications(
  session: Session | null,
  ids: number[]
): Promise<{ unread: number }> {
  return wpRequest(session, '/cdcf/v1/notifications/remove', {
    method: 'POST',
    json: { ids },
  })
}

interface WireHistoryEntry {
  kind: 'translation' | 'job'
  original_id?: number
  post_type?: string
  title?: string
  link?: string
  exists?: boolean
  languages?: {
    lang: string
    post_id: number
    status: string
    finished_at: number
    error: string
  }[]
  job_id?: string
  job_type?: string
  attempts?: number
  error?: string
  status: string
  queued_at: number
  finished_at: number
}

export async function fetchJobHistory(
  session: Session | null,
  query: JobHistoryQuery
): Promise<JobHistoryPage> {
  // WordPress rejects an empty value, so only what is set is sent.
  const params = new URLSearchParams()
  if (query.type) params.set('type', query.type)
  if (query.status) params.set('status', query.status)
  if (query.page && query.page > 1) params.set('page', String(query.page))
  const qs = params.toString()
  const r = await wpRequest<{
    entries: WireHistoryEntry[]
    page: number
    has_more: boolean
    types: string[]
  }>(session, `/cdcf/v1/activity/history${qs ? `?${qs}` : ''}`)
  return {
    entries: (r.entries ?? []).map((e): HistoryEntry => {
      if (e.kind === 'translation') {
        return {
          kind: 'translation',
          originalId: e.original_id ?? 0,
          postType: e.post_type ?? '',
          title: e.title ?? '',
          link: e.link ?? '',
          exists: Boolean(e.exists),
          status: e.status === 'failed' ? 'failed' : 'completed',
          queuedAt: e.queued_at,
          finishedAt: e.finished_at,
          languages: (e.languages ?? []).map((l) => ({
            lang: l.lang,
            postId: l.post_id,
            status: l.status,
            finishedAt: l.finished_at,
            error: l.error,
          })),
        }
      }
      return {
        kind: 'job',
        jobId: e.job_id ?? '',
        jobType: e.job_type ?? '',
        status: e.status,
        attempts: e.attempts ?? 0,
        queuedAt: e.queued_at,
        finishedAt: e.finished_at,
        error: e.error ?? '',
      }
    }),
    page: r.page,
    hasMore: Boolean(r.has_more),
    types: r.types ?? [],
  }
}

export interface ReaderLanguage {
  lang: string
  chosen: boolean
}

export function fetchReaderLanguage(
  session: Session | null
): Promise<ReaderLanguage> {
  return wpRequest(session, '/cdcf/v1/me/reader-language')
}

export function saveReaderLanguage(
  session: Session | null,
  body: { lang: string; chosen: boolean; follow?: boolean }
): Promise<ReaderLanguage> {
  return wpRequest(session, '/cdcf/v1/me/reader-language', {
    method: 'PUT',
    json: body,
  })
}

export async function fetchNotificationSettings(
  session: Session | null
): Promise<NotificationSettings> {
  const r = await wpRequest<{ settings: NotificationSettings }>(
    session,
    '/cdcf/v1/me/notification-settings'
  )
  return r.settings
}

/** Answers the settings as stored; what is left out keeps its choice. */
export async function saveNotificationSettings(
  session: Session | null,
  settings: NotificationChanges
): Promise<NotificationSettings> {
  const r = await wpRequest<{ settings: NotificationSettings }>(
    session,
    '/cdcf/v1/me/notification-settings',
    { method: 'PUT', json: { settings } }
  )
  return r.settings
}
