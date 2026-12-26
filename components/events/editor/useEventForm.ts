import { useCallback, useState, type RefObject } from 'react'
import { textOf, useTextEditor } from '@/components/articles/useTextEditor'
import {
  useArticleForm,
  type ArticleText,
} from '@/components/articles/useArticleForm'
import {
  parsePrice,
  type EventDetails,
  type EventDraft,
  type MyEventFull,
  type StartChange,
} from '@/lib/my-events'

export type EventForm = ReturnType<typeof useEventForm>

/** An event never saved starts in the browser's time zone. */
function startingDetails(event: MyEventFull, zones: string[]): EventDetails {
  const { begun, details } = event
  if (begun) return details
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  return zones.includes(timeZone) ? { ...details, timezone: timeZone } : details
}

/**
 * The fields of an event: those of an article, and its details. What is
 * written about it afterwards has an editor of its own.
 */
export function useEventForm(
  initial: MyEventFull,
  zones: string[],
  labels: { text: string; writeup: string },
  onEdit: RefObject<() => void>
) {
  const form = useArticleForm(initial, labels.text, onEdit)
  const [details, setDetails] = useState<EventDraft>(() =>
    startingDetails(initial, zones)
  )
  const writeup = useTextEditor(
    initial.details.writeup,
    labels.writeup,
    onEdit,
    'short'
  )
  const [change, setChange] = useState<StartChange>('')
  const { fill: fillTexts } = form
  /** The details as written, whichever field they are in. */
  const written = (): EventDraft => ({
    ...details,
    writeup: writeup ? textOf(writeup) : details.writeup,
  })
  return {
    ...form,
    details,
    writeup,
    /** Why the start changes, once the author has said so. */
    change,
    setChange,
    written,
    editDetails: (change: Partial<EventDraft>) => {
      setDetails((prev) => ({ ...prev, ...change }))
      onEdit.current()
    },
    fill: useCallback(
      (from: ArticleText) => {
        fillTexts(from)
        if (!from.details) return
        setDetails(from.details)
        writeup?.commands.setContent(from.details.writeup, {
          emitUpdate: false,
        })
      },
      [fillTexts, writeup]
    ),
    settle: (stored: ArticleText) => {
      form.settle(stored)
      if (stored.details) setDetails(stored.details)
    },
    adopt: (before: ArticleText, stored: ArticleText) => {
      const sent = before.details
      const now = stored.details
      if (!sent || !now) return
      const names = Object.keys(now) as (keyof EventDetails)[]
      setDetails((prev) => {
        const same = names.filter((name) => Object.is(prev[name], sent[name]))
        return {
          ...prev,
          ...Object.fromEntries(same.map((name) => [name, now[name]])),
        }
      })
    },
    read: (): ArticleText => ({ ...form.read(), details: written() }),
    extra: () => ({
      change,
      details: {
        ...written(),
        registration_url: details.registration_url.trim(),
        price: parsePrice(details.price) ?? 0,
        highlights: details.highlights.trim(),
      },
    }),
  }
}
