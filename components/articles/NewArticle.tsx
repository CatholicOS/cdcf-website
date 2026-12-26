'use client'

import { useId, useState } from 'react'
import { useLocale } from 'next-intl'
import { useEditorKind, usePageTexts } from '@/components/articles/EditorKind'
import { useRouter } from '@/src/i18n/navigation'
import { localeLabels } from '@/src/i18n/locale-labels'
import { locales, type Locale } from '@/src/i18n/routing'
import { jsonInit, reviewFetch } from '@/lib/review-client'

/** Start an article or event in a language, and open it. */
export function NewArticle() {
  const t = usePageTexts()
  const { api, list } = useEditorKind()
  const id = useId()
  const router = useRouter()
  const [lang, setLang] = useState<Locale>(useLocale() as Locale)
  const [status, setStatus] = useState<'idle' | 'creating' | 'failed'>('idle')

  const create = async () => {
    setStatus('creating')
    const result = await reviewFetch<{ id: number }>(
      api,
      jsonInit('POST', { lang })
    )
    if (result.ok) router.push(`${list}/${result.data.id}`)
    else setStatus('failed')
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void create()
      }}
      className="flex flex-wrap items-end gap-3"
    >
      <div>
        <label htmlFor={id} className="block text-sm font-medium">
          {t('language')}
        </label>
        <select
          id={id}
          value={lang}
          onChange={(e) => setLang(e.target.value as Locale)}
          className="mt-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          {locales.map((locale) => (
            <option key={locale} value={locale}>
              {localeLabels[locale]}
            </option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        disabled={status === 'creating'}
        className="cdcf-btn-primary text-sm disabled:opacity-50"
      >
        {t('new')}
      </button>
      {status === 'failed' && (
        <p role="alert" className="w-full text-sm text-red-700">
          {t('createFailed')}
        </p>
      )}
    </form>
  )
}
