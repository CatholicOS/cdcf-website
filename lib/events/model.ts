import type {
  WPEventNode,
  WPEventOrganizerNode,
  WPEventSeriesNode,
  WPImage,
} from '../wordpress/types'
import { isUpcoming, wallTimeToInstant } from './time'

export type EventStatus =
  'scheduled' | 'cancelled' | 'postponed' | 'rescheduled'
export type EventAttendance = 'in_person' | 'online' | 'hybrid'
export type EventOrganizer =
  | { kind: 'partner'; name: string; url: string | null; logo: WPImage | null }
  | { kind: 'academic'; name: string; slug: string; websiteUrl: string | null } // name = "{department}, {university}" or university

export interface EventPressItem {
  id: number
  headline: string
  outlet: string
  url: string
  language: string
  /** YYYY-MM-DD */
  date: string
}

export interface EventView {
  id: number
  slug: string
  title: string
  excerpt: string
  contentHtml: string
  image: WPImage | null
  start: Date
  end: Date
  timeZone: string
  previousStart: Date | null
  attendance: EventAttendance
  status: EventStatus
  venueName: string | null
  streetAddress: string | null
  postalCode: string | null
  city: string | null
  region: string | null
  country: string | null
  registrationUrl: string | null
  price: number
  currency: string
  hasWriteup: boolean
  highlights: string | null
  series: { slug: string; title: string } | null
  organizers: EventOrganizer[]
  press: EventPressItem[]
}

export interface EventSeriesView {
  id: number
  slug: string
  title: string
  contentHtml: string
  excerpt: string
  image: WPImage | null
  organizers: EventOrganizer[]
  events: EventView[]
}

const STATUSES: readonly EventStatus[] = [
  'scheduled',
  'cancelled',
  'postponed',
  'rescheduled',
]
const ATTENDANCE: readonly EventAttendance[] = ['in_person', 'online', 'hybrid']

function oneOf<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  fallback: T
): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function toOrganizers(
  nodes: WPEventOrganizerNode[] | undefined
): EventOrganizer[] {
  const out: EventOrganizer[] = []
  for (const n of nodes ?? []) {
    if (n.partner) {
      out.push({
        kind: 'partner',
        name: n.partner.title,
        url: n.partner.partnerFields?.partnerUrl || null,
        logo: n.partner.featuredImage?.node ?? null,
      })
    } else if (n.academic) {
      const f = n.academic.collaborationFields
      const university = f?.collabUniversity || n.academic.title
      out.push({
        kind: 'academic',
        name: f?.collabDepartment
          ? `${f.collabDepartment}, ${university}`
          : university,
        slug: n.academic.slug,
        websiteUrl: f?.collabWebsiteUrl || null,
      })
    }
    // Neither: the organizer has no translation in the page language.
  }
  return out
}

/**
 * Build the view of one event. Translated text comes from the page-language
 * post; shared fields from its English sibling (or, without one, from the
 * post itself). Returns null, logging once, when the start, end or time
 * zone cannot be turned into an instant.
 */
export function toEventView(node: WPEventNode): EventView | null {
  const local = node.eventFields
  const shared = node.english?.eventFields ?? local
  const timeZone = shared?.eventTimezone?.[0] ?? ''

  let start: Date
  let end: Date
  try {
    if (!shared?.eventStart) throw new RangeError('Missing event start')
    start = wallTimeToInstant(shared.eventStart, timeZone)
    end = shared.eventEnd ? wallTimeToInstant(shared.eventEnd, timeZone) : start
  } catch (error) {
    console.error(`Dropping event ${node.databaseId} (${node.slug}):`, error)
    return null
  }

  let previousStart: Date | null = null
  if (shared?.eventPreviousStart) {
    try {
      previousStart = wallTimeToInstant(shared.eventPreviousStart, timeZone)
    } catch {
      // A bad previous start only loses the "was …" badge text.
    }
  }

  const series = shared?.eventSeries?.nodes?.[0]?.translation ?? null

  return {
    id: node.databaseId,
    slug: node.slug,
    title: node.title,
    excerpt: node.excerpt ?? '',
    contentHtml: node.content ?? '',
    image: node.featuredImage?.node ?? null,
    start,
    end,
    timeZone,
    previousStart,
    attendance: oneOf(shared?.eventAttendance?.[0], ATTENDANCE, 'in_person'),
    status: oneOf(shared?.eventStatus?.[0], STATUSES, 'scheduled'),
    venueName: local?.eventVenueName || null,
    streetAddress: shared?.eventStreetAddress || null,
    postalCode: shared?.eventPostalCode || null,
    city: local?.eventCity || null,
    region: shared?.eventRegion || null,
    country: shared?.eventCountry?.[0] || null,
    registrationUrl: shared?.eventRegistrationUrl || null,
    price: shared?.eventPrice ?? 0,
    currency: shared?.eventPriceCurrency?.[0] || 'USD',
    hasWriteup: shared?.eventHasWriteup === true,
    highlights: local?.eventHighlights || null,
    series: series ? { slug: series.slug, title: series.title } : null,
    organizers: toOrganizers(shared?.eventOrganizers?.nodes),
    press: (shared?.eventPress?.nodes ?? []).map((p) => {
      const f = p.pressArticleFields
      return {
        id: p.databaseId,
        headline: p.title,
        outlet: f?.pressOutlet ?? '',
        url: f?.pressUrl ?? '',
        language: f?.pressLanguage?.[0] ?? '',
        date: (f?.pressDate ?? '').slice(0, 10),
      }
    }),
  }
}

/** Organizers come from the English series, like an event's shared fields. */
export function toEventSeriesView(
  node: WPEventSeriesNode,
  events: EventView[]
): EventSeriesView {
  const fields = node.english?.eventSeriesFields ?? node.eventSeriesFields
  return {
    id: node.databaseId,
    slug: node.slug,
    title: node.title,
    contentHtml: node.content ?? '',
    excerpt: node.excerpt ?? '',
    image: node.featuredImage?.node ?? null,
    organizers: toOrganizers(fields?.seriesOrganizers?.nodes),
    events,
  }
}

/** Upcoming soonest first; past most recent first. */
export function splitEvents(
  events: EventView[],
  now: Date
): { upcoming: EventView[]; past: EventView[] } {
  const upcoming = events.filter((e) => isUpcoming(e, now))
  const past = events.filter((e) => !isUpcoming(e, now))
  upcoming.sort((a, b) => a.start.getTime() - b.start.getTime())
  past.sort((a, b) => b.start.getTime() - a.start.getTime())
  return { upcoming, past }
}
