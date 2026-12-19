'use client'

import { useSyncExternalStore } from 'react'

const OPTIONS: Intl.DateTimeFormatOptions = {
  dateStyle: 'medium',
  timeStyle: 'short',
}

/**
 * A moment shown in the reader's time zone. The server writes it in UTC, and the
 * browser's own time zone replaces it once hydrated (the server snapshot of
 * `useSyncExternalStore`, so nothing mismatches).
 */
export function LocalTime({
  seconds,
  locale,
}: {
  seconds: number
  locale: string
}) {
  const date = new Date(seconds * 1000)
  const text = useSyncExternalStore(
    subscribeNever,
    () => new Intl.DateTimeFormat(locale, OPTIONS).format(date),
    () =>
      new Intl.DateTimeFormat(locale, { ...OPTIONS, timeZone: 'UTC' }).format(
        date
      )
  )
  return <time dateTime={date.toISOString()}>{text}</time>
}

const subscribeNever = () => () => {}
