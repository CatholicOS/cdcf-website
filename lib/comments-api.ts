/**
 * Server-only client for the comments on articles (`/cdcf/v1/article-comments`,
 * `/cdcf/v1/comments`). WordPress decides who may do what.
 */
import 'server-only'
import type { Session } from 'next-auth'
import { getAccessToken } from '@/lib/auth-utils'
import type { CommentAction, Conversation } from '@/lib/comments'
import { wpRequest } from '@/lib/review-api'

/** Public; signed in, it also holds one's own waiting comments. */
export function fetchConversation(
  session: Session | null,
  postId: number
): Promise<Conversation> {
  return wpRequest<Conversation>(
    session,
    `/cdcf/v1/article-comments/${postId}`,
    {
      anonymous: !getAccessToken(session),
    }
  )
}

export function writeComment(
  session: Session | null,
  postId: number,
  comment: { text: string; reply_to: number }
): Promise<Conversation> {
  return wpRequest<Conversation>(
    session,
    `/cdcf/v1/article-comments/${postId}`,
    {
      method: 'POST',
      json: comment,
    }
  )
}

export function moderateComment(
  session: Session | null,
  id: number,
  action: CommentAction
): Promise<Conversation> {
  return wpRequest<Conversation>(
    session,
    `/cdcf/v1/comments/${id}/moderation`,
    {
      method: 'POST',
      json: { action },
    }
  )
}

export function deleteComment(
  session: Session | null,
  id: number
): Promise<Conversation> {
  return wpRequest<Conversation>(session, `/cdcf/v1/comments/${id}`, {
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
