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

/** An event nothing was written in yet starts in the browser's time zone. */
function startingDetails(event: MyEventFull, zones: string[]): EventDetails {
  const { title, content, details } = event
  if (title || content || details.start) return details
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
