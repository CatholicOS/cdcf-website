'use client'

import { type FormEvent, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { asAccount, COMMENT_TIMEOUT_MS } from '@/lib/comments'
import { deadline } from '@/lib/deadline'
import { jsonInit, reviewFetch } from '@/lib/review-client'
import {
  CommentError,
  type CommentErrorKey,
  commentErrorKey,
} from './CommentError'

/** For an account still named by its email address: the name to show instead. */
export function NameForm({
  account,
  onSaved,
  onAccountChanged,
}: {
  account: string
  onSaved: () => void
  onAccountChanged: () => void
}) {
  const t = useTranslations('Comments')
  const id = useId()
  const [name, setName] = useState('')
  const [error, setError] = useState<CommentErrorKey | null>(null)
  const busy = useRef(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy.current) return
    busy.current = true
    setError(null)
    const result = await reviewFetch(
      '/api/me/public-name',
      asAccount(account, {
        ...jsonInit('PUT', { name }),
        signal: deadline(COMMENT_TIMEOUT_MS),
      })
    )
    busy.current = false
    // Named meanwhile, as in another tab: that will do.
    if (result.ok || result.code === 'name_already_set') onSaved()
    else if (result.code === 'account_changed') onAccountChanged()
    else setError(commentErrorKey(result.status, result.code))
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
      <p className="font-medium">{t('nameTitle')}</p>
      <label htmlFor={id} className="text-sm">
        {t('name')}
      </label>
      <input
        id={id}
        type="text"
        autoComplete="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        aria-describedby={`${id}-hint`}
        className="w-full max-w-sm rounded border border-gray-300 p-2"
      />
      <p id={`${id}-hint`} className="text-sm text-gray-600">
        {t('nameHint')}
      </p>
      <CommentError error={error} />
      <div>
        <button type="submit" className="cdcf-btn-primary">
          {t('saveName')}
        </button>
      </div>
    </form>
  )
}
