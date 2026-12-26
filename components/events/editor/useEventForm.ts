import { useCallback, useState, type RefObject } from 'react'
import {
  useArticleForm,
  type ArticleText,
} from '@/components/articles/useArticleForm'
import {
  parsePrice,
  type EventDetails,
  type EventDraft,
  type MyEventFull,
} from '@/lib/my-events'

export type EventForm = ReturnType<typeof useEventForm>

/** An event never saved starts in the browser's time zone. */
function startingDetails(event: MyEventFull, zones: string[]): EventDetails {
  const { begun, details } = event
  if (begun) return details
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  return zones.includes(timeZone) ? { ...details, timezone: timeZone } : details
}

/** The fields of an event: those of an article, and its details. */
export function useEventForm(
  initial: MyEventFull,
  zones: string[],
  labelId: string,
  onEdit: RefObject<() => void>
) {
  const form = useArticleForm(initial, labelId, onEdit)
  const [details, setDetails] = useState<EventDraft>(() =>
    startingDetails(initial, zones)
  )
  const { fill: fillTexts } = form
  return {
    ...form,
    details,
    editDetails: (change: Partial<EventDraft>) => {
      setDetails((prev) => ({ ...prev, ...change }))
      onEdit.current()
    },
    fill: useCallback(
      (from: ArticleText) => {
        fillTexts(from)
        if (from.details) setDetails(from.details)
      },
      [fillTexts]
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
    read: (): ArticleText => ({ ...form.read(), details }),
    extra: () => ({
      details: {
        ...details,
        registration_url: details.registration_url.trim(),
        price: parsePrice(details.price) ?? 0,
      },
    }),
  }
}
