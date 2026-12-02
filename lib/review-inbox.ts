/**
 * Pure helpers for the notification bell and the inbox page.
 */
import type { InboxItem } from '@/lib/review-types'

/** Fired on window when notifications were marked read outside the bell. */
export const INBOX_CHANGED_EVENT = 'cdcf:inbox-changed'

/**
 * Fired on window when the bell opens a notification. A notification for the
 * workspace already open only changes the hash, which neither remounts the
 * page nor fires hashchange, so the workspace listens for this instead.
 */
export const REVIEW_TARGET_EVENT = 'cdcf:review-target'

export type ReviewTargetDetail = { projectId: number; hash: string }

/**
 * Workspace anchors for events that carry no entry: a decision points to
 * the decision card. Every other event without an entry opens at the top.
 */
const SECTION_ANCHORS: Partial<Record<InboxItem['type'], string>> = {
  decision_recorded: 'decision',
  admin_override: 'decision',
}

/** The workspace, at the entry (or section) the event is about. */
export function inboxHref(item: InboxItem): string {
  const anchor = item.entry_id
    ? `entry-${item.entry_id}`
    : SECTION_ANCHORS[item.type]
  return `/review/${item.project.id}${anchor ? `#${anchor}` : ''}`
}

/** The message key under Review.inbox.event. */
export function inboxMessageKey(item: InboxItem): string {
  if (item.type === 'submission_received' && item.kind === 'referral')
    return 'referral_received'
  if (item.type === 'reply_posted' && item.to_you) return 'reply_posted_to_you'
  if (item.type === 'admin_override' && item.data.backfill === true)
    return 'admin_override_backfill'
  return item.type
}

/** The Review.inbox key that names an actor without an account name. */
export function inboxActorKey(item: InboxItem): 'submitter' | 'someone' | null {
  if (item.actor) return null
  return item.type === 'submitter_answered' ||
    item.type === 'submission_received'
    ? 'submitter'
    : 'someone'
}

export function inboxTitle(item: InboxItem): string {
  return item.project.title || '—'
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
]

export function relativeTime(date: Date, now: Date, locale: string): string {
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale, {
    numeric: 'auto',
    style: 'short',
  })
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size)
      return rtf.format(Math.trunc(seconds / size), unit)
  }
  return rtf.format(0, 'second')
}
