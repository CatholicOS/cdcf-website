'use client'

import { useEffect, useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  pendingReaderLanguageChoice,
  saveReaderLanguageChoice,
} from '@/lib/reader-language'

const LANGUAGES = [
  ['en', 'English'],
  ['it', 'Italiano'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['pt', 'Português'],
  ['de', 'Deutsch'],
] as const

/** Which language the reader's new-article notices come in. */
export default function ReaderLanguageChoice() {
  const t = useTranslations('Auth')
  const locale = useLocale()
  const id = useId()
  // A save started before the menu last closed is still the reader's latest
  // choice: shown, and waited for, instead of reading the stored one.
  const [pending] = useState(pendingReaderLanguageChoice)
  // '' follows the language the reader browses in.
  const [value, setValue] = useState(pending?.value ?? '')
  // Disabled until the stored choice is read, so the answer never replaces a
  // newer selection, and while a save is pending, so saves land in order.
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(pending !== null)

  useEffect(() => {
    if (pending) {
      let live = true
      pending.settled.then((settled) => {
        if (!live) return
        setValue(settled)
        setSaving(false)
        setLoaded(true)
      })
      return () => {
        live = false
      }
    }
    const controller = new AbortController()
    fetch('/api/me/reader-language', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (body && typeof body.lang === 'string') {
          setValue(body.chosen ? body.lang : '')
        }
      })
      .catch(() => {
        /* aborted or network error: leave as is */
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true)
      })
    return () => controller.abort()
  }, [pending])

  function change(next: string) {
    if (!loaded || saving || pendingReaderLanguageChoice()) return
    const previous = value
    setValue(next)
    setSaving(true)
    // Kept outside this component, so that it outlives the menu closing.
    saveReaderLanguageChoice(next, previous, locale).settled.then((settled) => {
      setValue(settled)
      setSaving(false)
    })
  }

  return (
    <div className="px-4 py-2">
      <label htmlFor={id} className="block text-xs text-gray-500">
        {t('noticesIn')}
      </label>
      <select
        id={id}
        value={value}
        disabled={!loaded || saving}
        onChange={(e) => change(e.target.value)}
        className="mt-1 block w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-700"
      >
        <option value="">{t('noticesFollow')}</option>
        {LANGUAGES.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </div>
  )
}
