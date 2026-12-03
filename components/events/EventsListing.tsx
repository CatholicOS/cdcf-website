import { getTranslations } from 'next-intl/server'
import { splitEvents, type EventView } from '@/lib/events/model'
import EventCard from './EventCard'
import PastEventsList from './PastEventsList'

/**
 * Upcoming events (soonest first, or a one-line notice when there are
 * none) then past events (most recent first, 12 at a time). With
 * `showEmptyNotice` false (series pages), an empty upcoming section is
 * left out altogether, heading included: only the Events page says so.
 */
export default async function EventsListing({
  events,
  locale,
  now = new Date(),
  showEmptyNotice = true,
}: {
  events: EventView[]
  locale: string
  now?: Date
  showEmptyNotice?: boolean
}) {
  const { upcoming, past } = splitEvents(events, now)
  const card = (event: EventView) => EventCard({ event, locale, now })
  const [t, upcomingCards, pastCards] = await Promise.all([
    getTranslations('events'),
    Promise.all(upcoming.map(card)),
    Promise.all(past.map(card)),
  ])
  return (
    <div className="cdcf-section space-y-16">
      {(upcoming.length > 0 || showEmptyNotice) && (
        <section>
          <h2 className="cdcf-heading text-3xl">{t('upcomingHeading')}</h2>
          {upcoming.length === 0 ? (
            <p className="mt-6 text-gray-600">{t('noUpcoming')}</p>
          ) : (
            <ul className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
              {upcomingCards.map((c, i) => (
                <li key={upcoming[i].id}>{c}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      {past.length > 0 && (
        <section>
          <h2 className="cdcf-heading mb-8 text-3xl">{t('pastHeading')}</h2>
          <PastEventsList
            cards={pastCards.map((c, i) => (
              <li key={past[i].id}>{c}</li>
            ))}
          />
        </section>
      )}
    </div>
  )
}
