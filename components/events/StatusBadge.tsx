import { getTranslations } from 'next-intl/server'
import type { EventView } from '@/lib/events/model'

/**
 * "Cancelled", "Postponed" or "Rescheduled — originally {date}", the date
 * shown in the event's own time zone; plain "Rescheduled" when the original
 * start is unknown. Nothing for a scheduled event.
 */
export default async function StatusBadge({
  event,
  locale,
}: {
  event: Pick<EventView, 'status' | 'previousStart' | 'timeZone'>
  locale: string
}) {
  const t = await getTranslations('events')
  let label: string
  switch (event.status) {
    case 'cancelled':
      label = t('statusCancelled')
      break
    case 'postponed':
      label = t('statusPostponed')
      break
    case 'rescheduled':
      if (!event.previousStart) {
        label = t('statusRescheduledNoDate')
        break
      }
      label = t('statusRescheduled', {
        date: new Intl.DateTimeFormat(locale, {
          timeZone: event.timeZone,
          dateStyle: 'long',
        }).format(event.previousStart),
      })
      break
    default:
      return null
  }
  return (
    <span className="inline-block rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-800 ring-1 ring-red-200">
      {label}
    </span>
  )
}
