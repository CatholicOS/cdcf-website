import type {
  WPEventNode,
  WPEventOrganizerNode,
  WPEventSeriesNode,
  WPEventShared,
  WPImage,
  WPPressArticle,
} from '../wordpress/types'
import { isUpcoming, wallTimeToInstant } from './time'
import { htmlToPlainText } from '@/lib/strip-html'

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
  /** The optional write-up added after the event; null when there is none. */
  writeupHtml: string | null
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

type EventLocalFields = NonNullable<WPEventNode['eventFields']>

/**
 * The start and end instants. Throws when the start is missing or a time
 * cannot be computed. An end before the start (an editing mistake WordPress
 * also rejects) is replaced by the start, so the event never shows a
 * reversed range or counts as past too early.
 */
function eventTiming(
  node: WPEventNode,
  shared: WPEventShared | null,
  timeZone: string
): { start: Date; end: Date } {
  if (!shared?.eventStart) throw new RangeError('Missing event start')
  const start = wallTimeToInstant(shared.eventStart, timeZone)
  const end = shared.eventEnd
    ? wallTimeToInstant(shared.eventEnd, timeZone)
    : start
  if (end.getTime() < start.getTime()) {
    console.warn('Event ends before it starts; using the start as the end', {
      id: node.databaseId,
      slug: node.slug,
    })
    return { start, end: start }
  }
  return { start, end }
}

/** The earlier start of a rescheduled event; a bad value only loses the badge text. */
function previousStartOf(
  shared: WPEventShared | null,
  timeZone: string
): Date | null {
  if (!shared?.eventPreviousStart) return null
  try {
    return wallTimeToInstant(shared.eventPreviousStart, timeZone)
  } catch {
    return null
  }
}

function toPress(nodes: WPPressArticle[] | undefined): EventPressItem[] {
  return (nodes ?? []).map((p) => {
    const f = p.pressArticleFields
    return {
      id: p.databaseId,
      headline: p.title,
      outlet: f?.pressOutlet ?? '',
      url: f?.pressUrl ?? '',
      language: f?.pressLanguage?.[0] ?? '',
      date: (f?.pressDate ?? '').slice(0, 10),
    }
  })
}

/** Location: names (venue, city) are translated, the rest shared. */
function toLocation(
  local: EventLocalFields | null,
  shared: WPEventShared | null
): Pick<
  EventView,
  'venueName' | 'streetAddress' | 'postalCode' | 'city' | 'region' | 'country'
> {
  return {
    venueName: local?.eventVenueName || null,
    streetAddress: shared?.eventStreetAddress || null,
    postalCode: shared?.eventPostalCode || null,
    city: local?.eventCity || null,
    region: shared?.eventRegion || null,
    country: shared?.eventCountry?.[0] || null,
  }
}

/** The shared, language-independent details other than time and place. */
function toSharedDetails(
  shared: WPEventShared | null
): Pick<
  EventView,
  | 'attendance'
  | 'status'
  | 'registrationUrl'
  | 'price'
  | 'currency'
  | 'series'
  | 'organizers'
  | 'press'
> {
  const series = shared?.eventSeries?.nodes?.[0]?.translation ?? null
  return {
    attendance: oneOf(shared?.eventAttendance?.[0], ATTENDANCE, 'in_person'),
    status: oneOf(shared?.eventStatus?.[0], STATUSES, 'scheduled'),
    registrationUrl: shared?.eventRegistrationUrl || null,
    price: shared?.eventPrice ?? 0,
    currency: shared?.eventPriceCurrency?.[0] || 'USD',
    series: series ? { slug: series.slug, title: series.title } : null,
    organizers: toOrganizers(shared?.eventOrganizers?.nodes),
    press: toPress(shared?.eventPress?.nodes),
  }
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

  let timing: { start: Date; end: Date }
  try {
    timing = eventTiming(node, shared, timeZone)
  } catch (error) {
    console.error('Dropping event', node.databaseId, node.slug, error)
    return null
  }

  return {
    id: node.databaseId,
    slug: node.slug,
    title: node.title,
    excerpt: node.excerpt ?? '',
    contentHtml: node.content ?? '',
    image: node.featuredImage?.node ?? null,
    ...timing,
    timeZone,
    previousStart: previousStartOf(shared, timeZone),
    ...toLocation(local, shared),
    highlights: local?.eventHighlights || null,
    writeupHtml: writeupOf(local?.eventWriteup),
    ...toSharedDetails(shared),
  }
}

/** The write-up HTML, or null when it is missing or has no visible text. */
function writeupOf(html: string | null | undefined): string | null {
  return html && htmlToPlainText(html) !== '' ? html : null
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
