import { getTranslations } from 'next-intl/server'
import { Link } from '@/src/i18n/navigation'
import { splitEvents, type EventView } from '@/lib/events/model'
import { localizeHref } from '@/lib/localized-href'
import { getLocalizedPagePaths } from '@/lib/wordpress/api'
import EventCard from './EventCard'

/**
 * The three soonest upcoming events and a link to all events, for the
 * home and blog pages. Nothing at all when no event is upcoming.
 */
export default async function UpcomingEventsStrip({
  events,
  locale,
  now = new Date(),
}: {
  events: EventView[]
  locale: string
  now?: Date
}) {
  const soonest = splitEvents(events, now).upcoming.slice(0, 3)
  if (soonest.length === 0) return null
  // The Events page's own path in this language, so the link does not go
  // through the canonical redirect (as in the header and footer).
  const [t, paths, cards] = await Promise.all([
    getTranslations('events'),
    getLocalizedPagePaths(locale),
    Promise.all(soonest.map((event) => EventCard({ event, locale, now }))),
  ])
  return (
    <section className="bg-gray-50">
      <div className="cdcf-section">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 className="cdcf-heading text-3xl sm:text-4xl">
            {t('upcomingHeading')}
          </h2>
          <Link
            href={localizeHref('/events', paths)}
            className="font-semibold text-cdcf-gold hover:text-cdcf-navy"
          >
            {t('seeAll')} →
          </Link>
        </div>
        <ul className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card, i) => (
            <li key={soonest[i].id}>{card}</li>
          ))}
        </ul>
      </div>
    </section>
  )
}
