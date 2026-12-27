'use client'

import { type FormEvent, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { COMMENT_MAX, commentLength } from '@/lib/comments'
import {
  CommentError,
  type CommentErrorKey,
  commentErrorKey,
  unconfirmed,
} from './CommentError'

export type PostResult =
  { ok: true } | { ok: false; status: number; code?: string }

/** Write a comment, or an answer when `onCancel` is given. */
export function CommentForm({
  startText,
  onKeep,
  textId,
  label,
  hint,
  waitingMax,
  posting,
  onPost,
  onCancel,
}: {
  /** The text kept from before. */
  startText: () => string
  onKeep: (text: string) => void
  textId: string
  label: string
  hint?: string
  waitingMax: number
  /** While a comment is sent, nothing is changed or closed. */
  posting: boolean
  /** Once posted, the text is no longer kept. */
  onPost: (text: string) => Promise<PostResult>
  onCancel?: () => void
}) {
  const t = useTranslations('Comments')
  const hintId = useId()
  // Rendered only in the browser, once the conversation is loaded.
  const [text, setText] = useState(startText)
  const [error, setError] = useState<CommentErrorKey | null>(null)
  const busy = useRef(false)
  const length = commentLength(text)

  const change = (value: string) => {
    setText(value)
    onKeep(value)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy.current || posting) return
    if (length === 0) return setError('empty_comment')
    if (length > COMMENT_MAX) return setError('comment_too_long')
    busy.current = true
    setError(null)
    const result = await onPost(text)
    busy.current = false
    if (result.ok) setText('')
    else if (unconfirmed(result.status)) setError('unconfirmed')
    else setError(commentErrorKey(result.status, result.code))
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel?.()
      }}
      className="mt-3 flex flex-col gap-2"
    >
      <label htmlFor={textId} className="text-sm font-medium">
        {label}
      </label>
      <textarea
        id={textId}
        rows={4}
        value={text}
        readOnly={posting}
        onChange={(event) => change(event.target.value)}
        aria-describedby={hint ? hintId : undefined}
        className="w-full rounded border border-gray-300 p-2"
      />
      {hint && (
        <p id={hintId} className="text-sm text-gray-600">
          {hint}
        </p>
      )}
      {length >= COMMENT_MAX * 0.9 && (
        <p className="text-sm text-gray-600">
          {t('length', { count: String(length), max: String(COMMENT_MAX) })}
        </p>
      )}
      <CommentError error={error} waitingMax={waitingMax} />
      <div className="flex items-center gap-4">
        <button type="submit" className="cdcf-btn-primary">
          {posting ? t('posting') : t('post')}
        </button>
        {onCancel && (
          <button
            type="button"
            disabled={posting}
            onClick={onCancel}
            className="underline"
          >
            {t('cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
