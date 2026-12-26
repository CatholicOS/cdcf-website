/**
 * Articles written on the website (/my-articles). WordPress decides who may
 * do what (includes/handlers/my-articles.php). No 'use client': used by the
 * pages and routes (server) and the editor (client).
 */
export type ArticleStatus = 'draft' | 'pending' | 'future' | 'publish'

export const ARTICLE_ACTIONS = ['save', 'publish', 'schedule', 'draft'] as const
export type ArticleAction = (typeof ARTICLE_ACTIONS)[number]

export interface MyArticle {
  id: number
  title: string
  status: ArticleStatus
  lang: string
  modified: string
  /** ISO 8601 while scheduled, otherwise ''. */
  publish_at: string
  /** Public address once published, otherwise ''. */
  link: string
  /** Whether it is our copy of a Substack post, edited there. */
  substack: boolean
  /** False for a Substack post, and when WordPress lets the author read only. */
  editable: boolean
}

export interface ArticlePermissions {
  publish: boolean
  upload: boolean
}

export interface ArticleImage {
  id: number
  url: string
  alt: string
}

export interface MyArticleFull extends MyArticle {
  content: string
  excerpt: string
  cover: ArticleImage | null
  version: string
  /** Whether the website's editor saved the text last. */
  web_edited: boolean
  /** Its edit screen in WordPress. */
  edit_url: string
  /** The author's WordPress user id: the signed-in user's own. */
  author: number
  /** Whether it will be translated when it goes public. */
  translate: boolean
  /** Whether it is a draft that was never public, which its author may delete. */
  deletable: boolean
  can: ArticlePermissions
}

export interface MyArticleList {
  articles: MyArticle[]
  has_more: boolean
  can: ArticlePermissions
}

export interface ArticleSave {
  version: string
  title: string
  content: string
  excerpt: string
  cover_id: number
  action: ArticleAction
  /** ISO 8601, for `schedule`. */
  publish_at: string
  translate: boolean
  /** The editor checked that it keeps the whole text (`keepsWholeText`). */
  lossless: boolean
}

export interface ArticleSaved extends MyArticleFull {
  /** Languages whose translation was queued by this save. */
  queued: string[]
  translation_failed: boolean
}

export const ARTICLE_BODY_MAX_BYTES = 1024 * 1024
export const ARTICLE_IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const ARTICLE_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]

/** The save in a request body, or the name of the first field that is wrong. */
export function parseArticleSave(
  body: Record<string, unknown>
): ArticleSave | string {
  for (const field of ['version', 'title', 'content', 'excerpt'] as const) {
    if (typeof body[field] !== 'string') return field
  }
  const {
    cover_id,
    translate = false,
    publish_at = '',
    lossless = false,
  } = body
  if (!Number.isInteger(cover_id) || (cover_id as number) < 0) return 'cover_id'
  if (typeof translate !== 'boolean') return 'translate'
  if (typeof lossless !== 'boolean') return 'lossless'
  if (typeof publish_at !== 'string') return 'publish_at'
  const action = ARTICLE_ACTIONS.find((a) => a === (body.action ?? 'save'))
  if (!action) return 'action'
  return {
    version: body.version as string,
    title: body.title as string,
    content: body.content as string,
    excerpt: body.excerpt as string,
    cover_id: cover_id as number,
    action,
    publish_at,
    translate,
    lossless,
  }
}

/** The `ArticleEditor.errors` message for a failed request. */
export function articleErrorKey(status: number, code?: string) {
  if (status === 401) return 'expired'
  switch (code) {
    case 'article_changed':
    case 'article_busy':
    case 'article_not_deletable':
      return 'changed'
    case 'edit_in_wordpress':
    case 'edit_on_substack':
    case 'event_locked':
      return 'inWordPress'
    case 'article_incomplete':
    case 'event_incomplete':
    case 'invalid_event':
    case 'event_change_needed':
      return 'incomplete'
    case 'invalid_date':
      return 'date'
    case 'file_too_large':
      return 'tooLarge'
    case 'unsupported_type':
      return 'imageType'
    case 'body_too_long':
      return 'tooLong'
    default:
      return 'generic'
  }
}
export type ArticleErrorKey = ReturnType<typeof articleErrorKey>

/** A Date as the value of a `datetime-local` input, in the local time zone. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}
