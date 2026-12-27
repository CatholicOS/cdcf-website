/**
 * Which kinds of notification reach the user's phone and email. WordPress
 * decides which kinds a user has, and their defaults
 * (includes/notices/preferences.php). No 'use client': used by the page
 * (server), the form (client) and the route.
 */
export const NOTIFICATION_KINDS = [
  'comments_waiting',
  'comments',
  'comment_replies',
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

/** Choices to save; kinds and channels left out keep what is stored. */
export type NotificationChanges = Partial<
  Record<NotificationKind, Partial<NotificationChoice>>
>

/** Choices of known kinds and channels; null when anything else is found. */
export function parseNotificationChanges(
  value: unknown
): NotificationChanges | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: NotificationChanges = {}
  for (const [kind, choice] of Object.entries(value)) {
    const known = NOTIFICATION_KINDS.find((k) => k === kind)
    if (!known || !choice || typeof choice !== 'object') return null
    const entries = Object.entries(choice)
    if (entries.length === 0) return null
    const parsed: Partial<NotificationChoice> = {}
    for (const [name, on] of entries) {
      const channel = NOTIFICATION_CHANNELS.find((c) => c === name)
      if (!channel || typeof on !== 'boolean') return null
      parsed[channel] = on
    }
    out[known] = parsed
  }
  return Object.keys(out).length > 0 ? out : null
}

/** The known kinds with both choices set; null when anything else is found. */
export function parseNotificationSettings(
  value: unknown
): NotificationSettings | null {
  const parsed = parseNotificationChanges(value)
  const complete =
    parsed &&
    Object.values(parsed).every((choice) =>
      NOTIFICATION_CHANNELS.every((channel) => channel in choice)
    )
  return complete ? (parsed as NotificationSettings) : null
}

/**
 * What differs between the settings as loaded and as edited. A choice missing
 * from `loaded` is not known to be stored, so it always counts as changed.
 */
export function changedNotificationSettings(
  loaded: NotificationChanges,
  edited: NotificationSettings
): NotificationChanges {
  const out: NotificationChanges = {}
  for (const kind of NOTIFICATION_KINDS) {
    for (const channel of NOTIFICATION_CHANNELS) {
      const on = edited[kind]?.[channel]
      if (on !== undefined && on !== loaded[kind]?.[channel]) {
        out[kind] = { ...out[kind], [channel]: on }
      }
    }
  }
  return out
}

/** `loaded` without the choices in `sent`, which may or may not be stored. */
export function withoutSentChoices(
  loaded: NotificationChanges,
  sent: NotificationChanges
): NotificationChanges {
  const out: NotificationChanges = { ...loaded }
  for (const kind of NOTIFICATION_KINDS) {
    for (const channel of NOTIFICATION_CHANNELS) {
      if (sent[kind]?.[channel] === undefined) continue
      out[kind] = { ...out[kind], [channel]: undefined }
    }
  }
  return out
}
