'use client'

import { type FormEvent, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { COMMENT_MAX, commentLength } from '@/lib/comments'
import {
  CommentError,
  type CommentErrorKey,
  commentErrorKey,
} from './CommentError'

/** Where a text is kept until it is posted; storage may be refused. */
const kept = {
  read(key: string): string {
    try {
      return sessionStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  },
  write(key: string, text: string) {
    try {
      if (text) sessionStorage.setItem(key, text)
      else sessionStorage.removeItem(key)
    } catch {
      /* the text is then kept only while the page is open */
    }
  },
}

/** The text of this form, and after it that of one whose place is gone. */
function keptText(key: string, orphan?: string): string {
  if (!orphan) return kept.read(key)
  const text = [kept.read(key), kept.read(orphan)].filter(Boolean).join('\n\n')
  kept.write(key, text)
  kept.write(orphan, '')
  return text
}

export type PostResult =
  { ok: true } | { ok: false; status: number; code?: string }

/** Write a comment, or an answer when `onCancel` is given. */
export function CommentForm({
  storageKey,
  orphanKey,
  textId,
  label,
  hint,
  waitingMax,
  onPost,
  onCancel,
}: {
  storageKey: string
  /** Where the text of an answer is kept whose comment is gone. */
  orphanKey?: string
  textId: string
  label: string
  hint?: string
  waitingMax: number
  onPost: (text: string) => Promise<PostResult>
  onCancel?: () => void
}) {
  const t = useTranslations('Comments')
  const hintId = useId()
  // Rendered only in the browser, once the conversation is loaded.
  const [text, setText] = useState(() => keptText(storageKey, orphanKey))
  const [error, setError] = useState<CommentErrorKey | null>(null)
  const [posting, setPosting] = useState(false)
  const busy = useRef(false)
  const length = commentLength(text)

  const change = (value: string) => {
    setText(value)
    kept.write(storageKey, value)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy.current) return
    if (length === 0) return setError('empty_comment')
    if (length > COMMENT_MAX) return setError('comment_too_long')
    busy.current = true
    setPosting(true)
    setError(null)
    const result = await onPost(text)
    busy.current = false
    setPosting(false)
    if (result.ok) change('')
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
          <button type="button" onClick={onCancel} className="underline">
            {t('cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
