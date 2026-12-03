import Image from 'next/image'
import { getTranslations } from 'next-intl/server'
import { Link } from '@/src/i18n/navigation'
import type { EventView } from '@/lib/events/model'
import { formatEventWhen, isUpcoming } from '@/lib/events/time'
import RegisterButton from './RegisterButton'
import StatusBadge from './StatusBadge'

/**
 * One event in a list: cover, status, title linked to the event page,
 * date in the event's time zone, and where. An upcoming card offers
 * registration; a past one shows its highlights line, if any, and links to
 * the write-up or the event details.
 */
export default async function EventCard({
  event,
  locale,
  now = new Date(),
}: {
  event: EventView
  locale: string
  now?: Date
}) {
  const t = await getTranslations('events')
  const href = `/events/${event.slug}`
  const upcoming = isUpcoming(event, now)
  const place = event.city || event.venueName
  const where =
    event.attendance === 'online'
      ? t('online')
      : event.attendance === 'hybrid'
        ? [place, t('alsoOnline')].filter(Boolean).join(' · ')
        : place

  // Awaited here rather than nested as JSX, so the card resolves as a whole.
  const [badge, register] = await Promise.all([
    StatusBadge({ event, locale }),
    upcoming ? RegisterButton({ event, now }) : null,
  ])

  return (
    <article className="cdcf-card flex h-full flex-col overflow-hidden p-0">
      {event.image && (
        <div className="aspect-video overflow-hidden">
          <Image
            src={event.image.sourceUrl}
            alt={event.image.altText || event.title}
            width={event.image.mediaDetails?.width || 800}
            height={event.image.mediaDetails?.height || 450}
            sizes="(min-width: 1024px) 384px, (min-width: 640px) 50vw, 100vw"
            className="h-full w-full object-cover"
          />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-6">
        {badge && <div>{badge}</div>}
        <h3 className="font-serif text-lg font-bold text-cdcf-navy">
          <Link href={href} className="hover:text-cdcf-gold">
            {event.title}
          </Link>
        </h3>
        <p className="text-sm text-gray-600">
          {formatEventWhen(event, locale)}
        </p>
        {where && <p className="text-sm text-gray-600">{where}</p>}
        {!upcoming && event.highlights && (
          <p data-highlights="" className="text-sm font-medium text-cdcf-navy">
            {event.highlights}
          </p>
        )}
        <div className="mt-auto pt-4">
          {upcoming ? (
            register
          ) : (
            <Link
              href={href}
              className="text-sm font-semibold text-cdcf-gold hover:text-cdcf-navy"
            >
              {event.writeupHtml ? t('readWhatHappened') : t('eventDetails')}
            </Link>
          )}
        </div>
      </div>
    </article>
  )
}
