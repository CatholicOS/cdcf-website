'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { XMarkIcon } from '@heroicons/react/24/outline'
import { useRouter } from '@/src/i18n/navigation'
import { jsonInit, reviewFetch } from '@/lib/review-client'
import { INBOX_CHANGED_EVENT } from '@/lib/review-inbox'

/**
 * A notification in a list, with a button that removes it from the user's own
 * list. The row goes when the page is read again; when the removal fails it
 * stays, with a message.
 */
export function RemovableRow({
  source,
  id,
  children,
}: {
  /** `review`: an inbox event id; `notice`: a general notice id. */
  source: 'review' | 'notice'
  id: number
  children: ReactNode
}) {
  const t = useTranslations('Notices')
  const router = useRouter()
  const button = useRef<HTMLButtonElement>(null)
  const uid = useId()
  const [status, setStatus] = useState<'idle' | 'removing' | 'failed'>('idle')

  const remove = async () => {
    if (status === 'removing') return
    setStatus('removing')
    const result = await (source === 'review'
      ? reviewFetch(
          '/api/review/inbox/remove',
          jsonInit('POST', { event_ids: [id] })
        )
      : reviewFetch(
          '/api/notifications/remove',
          jsonInit('POST', { ids: [id] })
        ))
    if (!result.ok) {
      setStatus('failed')
      return
    }
    // This row is about to go: a keyboard user continues on the next one, else
    // the one before, or at the page's title when none is left.
    if (button.current && document.activeElement === button.current) {
      const row = button.current.closest('li')
      const rows = [...(row?.parentElement?.children ?? [])]
      const at = row ? rows.indexOf(row) : 0
      // Not a row already removed, which stays until the page is read again.
      const target =
        [...rows.slice(at + 1), ...rows.slice(0, at).reverse()]
          .map((r) =>
            r.querySelector<HTMLElement>('[data-remove][aria-disabled="false"]')
          )
          .find((el) => el !== null) ??
        row?.closest('main')?.querySelector<HTMLElement>('h1')
      if (target?.tagName === 'H1') target.tabIndex = -1
      target?.focus()
    }
    // The header bell keeps its own count; tell it to fetch a fresh one.
    window.dispatchEvent(new Event(INBOX_CHANGED_EVENT))
    router.refresh()
  }

  return (
    <li>
      <div className="flex items-start">
        <div id={`${uid}-text`} className="min-w-0 flex-1">
          {children}
        </div>
        <button
          ref={button}
          id={`${uid}-remove`}
          type="button"
          data-remove
          title={t('remove')}
          aria-label={t('remove')}
          aria-labelledby={`${uid}-remove ${uid}-text`}
          // Not `disabled`, which would drop the keyboard focus.
          aria-disabled={status === 'removing'}
          onClick={() => void remove()}
          className="m-2 shrink-0 rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 aria-disabled:opacity-50"
        >
          <XMarkIcon className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {status === 'failed' && (
        <p role="alert" className="px-4 pb-3 text-sm text-red-700">
          {t('removeFailed')}
        </p>
      )}
    </li>
  )
}
