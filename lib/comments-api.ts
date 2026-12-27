/**
 * Server-only client for the comments on articles (`/cdcf/v1/article-comments`,
 * `/cdcf/v1/comments`). WordPress decides who may do what.
 */
import 'server-only'
import { createHash } from 'node:crypto'
import type { Session } from 'next-auth'
import { getAccessToken } from '@/lib/auth-utils'
import type { CommentAction, Conversation } from '@/lib/comments'
import { ReviewApiError, wpRequest } from '@/lib/review-api'

/**
 * The token's own name for the account, which stays when its email address
 * changes. Read without checking the token: WordPress does that.
 */
function subjectOf(token: string): string | undefined {
  try {
    const claims = Buffer.from(token.split('.')[1] ?? '', 'base64url')
    const { sub } = JSON.parse(claims.toString('utf8'))
    return typeof sub === 'string' && sub ? sub : undefined
  } catch {
    return undefined
  }
}

/** One value per account, by which the browser tells them apart. */
export function accountOf(session: Session | null): string {
  const token = getAccessToken(session)
  if (!token) return ''
  return createHash('sha256')
    .update(subjectOf(token) ?? session?.user?.email ?? '')
    .digest('base64url')
    .slice(0, 16)
}

/** WordPress's answer to each request is the conversation as this person sees it. */
async function conversation(
  session: Session | null,
  path: string,
  options: Parameters<typeof wpRequest>[2]
): Promise<Conversation> {
  const answer = await wpRequest<Conversation | null>(session, path, options)
  // As when the body could not be read: whether it was done is not known.
  if (!Array.isArray(answer?.comments))
    throw new ReviewApiError('No conversation in the answer', 502)
  return { ...answer, account: accountOf(session) }
}

/** Public; signed in, it also holds one's own waiting comments. */
export function fetchConversation(
  session: Session | null,
  postId: number
): Promise<Conversation> {
  return conversation(session, `/cdcf/v1/article-comments/${postId}`, {
    anonymous: !getAccessToken(session),
  })
}

export function writeComment(
  session: Session | null,
  postId: number,
  comment: { text: string; reply_to: number }
): Promise<Conversation> {
  return conversation(session, `/cdcf/v1/article-comments/${postId}`, {
    method: 'POST',
    json: comment,
  })
}

export function moderateComment(
  session: Session | null,
  id: number,
  action: CommentAction
): Promise<Conversation> {
  return conversation(session, `/cdcf/v1/comments/${id}/moderation`, {
    method: 'POST',
    json: { action },
  })
}

export function deleteComment(
  session: Session | null,
  id: number
): Promise<Conversation> {
  return conversation(session, `/cdcf/v1/comments/${id}`, {
    method: 'DELETE',
  })
}

export function setPublicName(
  session: Session | null,
  name: string
): Promise<{ name: string }> {
  return wpRequest<{ name: string }>(session, '/cdcf/v1/me/public-name', {
    method: 'PUT',
    json: { name },
  })
}
