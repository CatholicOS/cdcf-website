/**
 * Events written on the website (/my-events): articles with an event's
 * details. WordPress decides who may do what, and checks every detail
 * (includes/handlers/my-events.php). No 'use client': used by the pages and
 * routes (server) and the editor (client).
 */
import {
  parseArticleSave,
  type ArticlePermissions,
  type ArticleSave,
  type ArticleSaved,
  type MyArticle,
  type MyArticleFull,
} from '@/lib/my-articles'

export const ATTENDANCES = ['in_person', 'online', 'hybrid'] as const
export type Attendance = (typeof ATTENDANCES)[number]

const TEXTS = [
  'start',
  'end',
  'timezone',
  'venue_name',
  'street_address',
  'postal_code',
  'city',
  'region',
  'country',
  'registration_url',
  'currency',
] as const

export interface EventDetails extends Record<(typeof TEXTS)[number], string> {
  attendance: Attendance
  /** 0 when it is free. */
  price: number
  /** The English version of the series, 0 for none. */
  series: number
  /** The English versions of the co-organizers. */
  organizers: number[]
}

/** Something to pick, by its id in WordPress. */
export interface EventChoice {
  id: number
  title: string
}

/** What the form offers; countries are named by the browser. */
export interface EventOptions {
  series: EventChoice[]
  organizers: EventChoice[]
  timezones: { id: string; title: string }[]
  countries: string[]
  currencies: string[]
}

export interface MyEvent extends MyArticle {
  author_name: string
  /** `YYYY-MM-DD HH:MM:SS` at the venue, or ''. */
  start: string
  timezone: string
}

export interface EventPermissions extends ArticlePermissions {
  /** Whether they manage everyone's events. */
  all: boolean
}

export interface MyEventFull extends MyArticleFull {
  author_name: string
  details: EventDetails
  /** The series and organizers it has, which may no longer be offered. */
  linked: EventChoice[]
  /** Whether a language version belongs to somebody else. */
  locked: boolean
}

export interface MyEventList {
  events: MyEvent[]
  has_more: boolean
  can: EventPermissions
}

export interface EventSave extends ArticleSave {
  details: EventDetails
}

export interface EventSaved extends MyEventFull, ArticleSaved {
  /** Whether its text changed while it was being translated. */
  requeued: boolean
}

const isId = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 0

export function isEventDetails(value: unknown): value is EventDetails {
  if (!value || typeof value !== 'object') return false
  const it = value as Record<string, unknown>
  return (
    TEXTS.every((name) => typeof it[name] === 'string') &&
    ATTENDANCES.some((attendance) => attendance === it.attendance) &&
    Number.isFinite(it.price) &&
    isId(it.series) &&
    Array.isArray(it.organizers) &&
    it.organizers.every(isId)
  )
}

/** The save in a request body, or the name of the first field that is wrong. */
export function parseEventSave(
  body: Record<string, unknown>
): EventSave | string {
  const save = parseArticleSave(body)
  if (typeof save === 'string') return save
  if (!isEventDetails(body.details)) return 'details'
  const { attendance, price, series, organizers } = body.details
  const details = { attendance, price, series, organizers } as EventDetails
  for (const name of TEXTS) details[name] = body.details[name]
  return { ...save, details }
}

export type MissingPart = 'title' | 'text' | 'start' | 'country'

/** What an event still needs to go public. */
export function missingForPublishing(
  title: string,
  content: string,
  details: Pick<EventDetails, 'start' | 'country' | 'attendance'>
): MissingPart[] {
  const missing: MissingPart[] = []
  if (!title.trim()) missing.push('title')
  if (!content.replace(/<[^>]*>/g, '').trim()) missing.push('text')
  if (!details.start) missing.push('start')
  if (!details.country && details.attendance !== 'online') {
    missing.push('country')
  }
  return missing
}
