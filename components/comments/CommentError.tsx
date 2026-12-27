'use client'

import { useTranslations } from 'next-intl'
import { SignInAgain } from '@/components/review/SignInAgain'
import { COMMENT_MAX } from '@/lib/comments'

const KNOWN = [
  'empty_comment',
  'comment_too_long',
  'comments_closed',
  'comment_not_found',
  'too_many_waiting',
  'too_fast',
  'already_decided',
  'invalid_name',
] as const
export type CommentErrorKey =
  (typeof KNOWN)[number] | 'expired' | 'unconfirmed' | 'generic'

/** Whether the request may have been carried out all the same. */
export const unconfirmed = (status: number) => status === 0 || status >= 500

export function commentErrorKey(
  status: number,
  code?: string
): CommentErrorKey {
  if (status === 401) return 'expired'
  return KNOWN.find((key) => key === code) ?? 'generic'
}

export function CommentError({
  error,
  waitingMax = 0,
}: {
  error: CommentErrorKey | null
  waitingMax?: number
}) {
  const t = useTranslations('Comments')
  if (!error) return null
  const max = error === 'too_many_waiting' ? waitingMax : COMMENT_MAX
  return (
    <p role="alert" className="text-sm text-red-700">
      {t(`errors.${error}`, { max: String(max) })}{' '}
      {error === 'expired' && <SignInAgain />}
    </p>
  )
}
