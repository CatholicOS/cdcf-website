import { htmlToPlainText } from '../strip-html'
import type { EventView } from './model'
import { registrationPlatform } from './registration'
import { isoWithOffset, isUpcoming } from './time'

const STATUS_URL = {
  scheduled: 'https://schema.org/EventScheduled',
  cancelled: 'https://schema.org/EventCancelled',
  postponed: 'https://schema.org/EventPostponed',
  rescheduled: 'https://schema.org/EventRescheduled',
} as const

const ATTENDANCE_URL = {
  in_person: 'https://schema.org/OfflineEventAttendanceMode',
  online: 'https://schema.org/OnlineEventAttendanceMode',
  hybrid: 'https://schema.org/MixedEventAttendanceMode',
} as const

/** Keep only the entries that have a value. */
function compact(entries: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(entries).filter(([, v]) => v !== null && v !== '')
  )
}

/**
 * schema.org/Event for an event page, following Google's Event structured
 * data guidance. Pure: `now` decides whether offers are still shown.
 */
export function buildEventJsonLd(
  event: EventView,
  opts: { locale: string; pageUrl: string; siteUrl: string; now: Date }
): Record<string, unknown> {
  const { locale, pageUrl, siteUrl, now } = opts
  const registrationOk = registrationPlatform(event.registrationUrl) !== null
  const localePrefix = locale === 'en' ? '' : `/${locale}`

  const addressParts = compact({
    streetAddress: event.streetAddress,
    postalCode: event.postalCode,
    addressLocality: event.city,
    addressRegion: event.region,
    addressCountry: event.country,
  })
  const place = {
    '@type': 'Place',
    name: event.venueName ?? undefined,
    // No PostalAddress at all rather than an empty one.
    ...(Object.keys(addressParts).length > 0 && {
      address: { '@type': 'PostalAddress', ...addressParts },
    }),
  }
  const virtual = {
    '@type': 'VirtualLocation',
    url: registrationOk ? event.registrationUrl : pageUrl,
  }
  const location =
    event.attendance === 'online'
      ? virtual
      : event.attendance === 'hybrid'
        ? [place, virtual]
        : place

  const organizer = [
    {
      '@type': 'Organization',
      name: 'Catholic Digital Commons Foundation',
      url: siteUrl,
    },
    ...event.organizers.map((o) => ({
      '@type': 'Organization',
      name: o.name,
      url:
        o.kind === 'partner'
          ? (o.url ?? undefined)
          : (o.websiteUrl ??
            `${siteUrl}${localePrefix}/academic-collaborations/${o.slug}`),
    })),
  ]

  const description = htmlToPlainText(event.excerpt)
  const json: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    startDate: isoWithOffset(event.start, event.timeZone),
    endDate: isoWithOffset(event.end, event.timeZone),
    location,
    eventStatus: STATUS_URL[event.status],
    eventAttendanceMode: ATTENDANCE_URL[event.attendance],
    inLanguage: locale,
    ...(description && { description }),
    organizer,
  }

  if (event.status === 'rescheduled' && event.previousStart) {
    json.previousStartDate = isoWithOffset(event.previousStart, event.timeZone)
  }
  if (event.image) json.image = event.image.sourceUrl
  if (
    isUpcoming(event, now) &&
    event.status !== 'cancelled' &&
    event.status !== 'postponed' &&
    registrationOk
  ) {
    json.offers = {
      '@type': 'Offer',
      url: event.registrationUrl,
      price: event.price,
      priceCurrency: event.currency,
      availability: 'https://schema.org/InStock',
    }
  }
  return json
}
