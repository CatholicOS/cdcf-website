/**
 * Comments on articles, as WordPress answers them
 * (includes/handlers/comments.php). No 'use client': used by the routes
 * (server) and the components (client).
 */
export const COMMENT_MAX = 5000
/** How long the browser waits for an answer about comments. */
export const COMMENT_TIMEOUT_MS = 30_000

export interface ArticleComment {
  id: number
  /** The first comment of its thread; its own id for that comment. */
  thread: number
  /** Empty for the comment of a deleted account. */
  name: string
  is_author: boolean
  mine: boolean
  waiting: boolean
  /** Only holds the place of a thread's first comment that is gone. */
  deleted: boolean
  lang: string
  date: string
  text: string
  /** The person answered, when it is not the thread's first comment. */
  answers: string
}

export interface Conversation {
  comments: ArticleComment[]
  /** Whose view this is, without naming them; empty when signed out. */
  account: string
  open: boolean
  can: { write: boolean; moderate: boolean }
  name_needed: boolean
  waiting_max: number
  /** The comment just written. */
  added?: number
}

/**
 * Whose view a request was made from. Another account may have signed in since,
 * in another tab, and nothing must be done in its name.
 */
export const ACCOUNT_HEADER = 'X-CDCF-Account'

export function asAccount(account: string, init: RequestInit): RequestInit {
  const headers = new Headers(init.headers)
  headers.set(ACCOUNT_HEADER, account)
  return { ...init, headers }
}

export const COMMENT_ACTIONS = ['approve', 'reject', 'spam'] as const
export type CommentAction = (typeof COMMENT_ACTIONS)[number]

/**
 * In characters, as WordPress counts them (`cdcf_sanitize_comment_text()`): an
 * emoji is one, and more than one empty line in a row counts as one.
 */
export function commentLength(text: string): number {
  const stored = text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]/gu, '')
    .replace(/\n{3,}/g, '\n\n')
  return [...stored.trim()].length
}

/** A web address, without the punctuation of the sentence around it. */
function trimAddress(found: string): string {
  let url = found
  for (;;) {
    const last = url.at(-1) ?? ''
    const unopened =
      last === ')' && url.split(')').length > url.split('(').length
    if (!unopened && !'.,;:!?\'"»”’'.includes(last)) return url
    if (url === '') return url
    url = url.slice(0, -1)
  }
}

export interface CommentPart {
  text: string
  /** Where it begins in the comment. */
  at: number
  href?: string
}

/** The text in pieces, those with `href` being web addresses. */
export function commentParts(text: string): CommentPart[] {
  const parts: CommentPart[] = []
  let end = 0
  for (const match of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = trimAddress(match[0])
    if (!URL.canParse(url)) continue
    if (match.index > end)
      parts.push({ text: text.slice(end, match.index), at: end })
    parts.push({ text: url, at: match.index, href: url })
    end = match.index + url.length
  }
  if (end < text.length) parts.push({ text: text.slice(end), at: end })
  return parts
}

export interface CommentThread {
  first: ArticleComment
  answers: ArticleComment[]
}

/** WordPress sends each thread's first comment before its answers. */
export function threadsOf(comments: ArticleComment[]): CommentThread[] {
  const threads = new Map<number, CommentThread>()
  for (const comment of comments) {
    const thread = threads.get(comment.thread)
    if (thread) thread.answers.push(comment)
    else threads.set(comment.thread, { first: comment, answers: [] })
  }
  return [...threads.values()]
}
