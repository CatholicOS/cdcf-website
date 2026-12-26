'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { ArticleComment, CommentAction } from '@/lib/comments'

export type CommentChange = CommentAction | 'delete'

function changesFor(
  comment: ArticleComment,
  moderator: boolean
): CommentChange[] {
  const decide: CommentChange[] = !moderator
    ? []
    : comment.waiting
      ? ['approve', 'reject', 'spam']
      : comment.mine
        ? []
        : ['spam']
  const remove = comment.mine || (moderator && !comment.waiting)
  return remove ? [...decide, 'delete'] : decide
}

/** Decide about a comment, or delete it after asking. */
export function CommentActions({
  comment,
  moderator,
  onChange,
}: {
  comment: ArticleComment
  moderator: boolean
  onChange: (change: CommentChange) => Promise<void>
}) {
  const t = useTranslations('Comments')
  const [asking, setAsking] = useState(false)
  const busy = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const remove = useRef<HTMLButtonElement>(null)
  const asked = useRef(false)

  useEffect(() => {
    if (asking) cancel.current?.focus()
    else if (asked.current) remove.current?.focus()
    asked.current = asking
  }, [asking])

  const run = async (change: CommentChange) => {
    if (busy.current) return
    busy.current = true
    await onChange(change)
    busy.current = false
    setAsking(false)
  }

  if (asking) {
    return (
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>{t('confirmDelete')}</span>
        <button
          type="button"
          onClick={() => void run('delete')}
          className="text-red-700 underline"
        >
          {t('delete')}
        </button>
        <button
          ref={cancel}
          type="button"
          onClick={() => setAsking(false)}
          className="underline"
        >
          {t('cancel')}
        </button>
      </span>
    )
  }

  return changesFor(comment, moderator).map((change) => (
    <button
      key={change}
      ref={change === 'delete' ? remove : undefined}
      type="button"
      onClick={() => (change === 'delete' ? setAsking(true) : void run(change))}
      aria-label={t('actionFor', {
        action: t(change),
        name: comment.name || t('formerMember'),
      })}
      className="underline"
    >
      {t(change)}
    </button>
  ))
}
