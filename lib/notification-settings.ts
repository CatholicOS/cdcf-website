/**
 * Which kinds of notification reach the user's phone and email. WordPress
 * decides which kinds a user has, and their defaults
 * (includes/notices/preferences.php). No 'use client': used by the page
 * (server), the form (client) and the route.
 */
export const NOTIFICATION_KINDS = [
  'decisions',
  'answers',
  'replies_to_me',
  'discussion',
  'reviews',
  'attachments',
  'articles',
  'translations',
] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

export const NOTIFICATION_CHANNELS = ['push', 'email'] as const
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number]

export type NotificationChoice = Record<NotificationChannel, boolean>
/** Only the kinds the user can receive. */
export type NotificationSettings = Partial<
  Record<NotificationKind, NotificationChoice>
>

/** The known kinds with both choices set; null when anything else is found. */
export function parseNotificationSettings(
  value: unknown
): NotificationSettings | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: NotificationSettings = {}
  for (const [kind, choice] of Object.entries(value)) {
    const known = NOTIFICATION_KINDS.find((k) => k === kind)
    if (!known || !choice || typeof choice !== 'object') return null
    const { push, email, ...rest } = choice as Record<string, unknown>
    if (typeof push !== 'boolean' || typeof email !== 'boolean') return null
    if (Object.keys(rest).length > 0) return null
    out[known] = { push, email }
  }
  return Object.keys(out).length > 0 ? out : null
}
