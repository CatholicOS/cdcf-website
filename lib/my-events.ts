/**
 * Events written on the website (/my-events): articles with an event's
 * details. WordPress decides who may do what, and checks every detail
 * (includes/handlers/my-events.php). No 'use client': used by the pages and
 * routes (server) and the editor (client).
 */
import { isHttpUrl } from '@/lib/events/registration'
import type { EventAttendance, EventStatus } from '@/lib/events/model'
import {
  parseArticleSave,
  type ArticlePermissions,
  type ArticleSave,
  type ArticleSaved,
  type MyArticle,
  type MyArticleFull,
} from '@/lib/my-articles'

export const ATTENDANCES: readonly EventAttendance[] = [
  'in_person',
  'online',
  'hybrid',
]

const STATUSES: readonly EventStatus[] = [
  'scheduled',
  'cancelled',
  'postponed',
  'rescheduled',
]

/** Why the start of a published event changes; '' when it does not. */
export type StartChange = '' | 'correction' | 'rescheduled'
const START_CHANGES: readonly StartChange[] = ['', 'correction', 'rescheduled']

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
  'previous_start',
  'highlights',
  'writeup',
] as const

export interface EventDetails extends Record<(typeof TEXTS)[number], string> {
  attendance: EventAttendance
  /** 0 when it is free. */
  price: number
  /** The English version of the series, 0 for none. */
  series: number
  /** The English versions of the co-organizers. */
  organizers: number[]
  /** `previous_start` is what a rescheduled one had; WordPress sets it. */
  status: EventStatus
  /** Articles about it elsewhere. */
  press: number[]
}

/** The details being written: the price is text until it is saved. */
export type EventDraft = Omit<EventDetails, 'price'> & {
  price: string | number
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
  press: EventChoice[]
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
  /** The series, organizers and press it has, which may no longer be offered. */
  linked: EventChoice[]
  /** Whether the write-up is as this editor saved it. */
  writeup_web_edited: boolean
  /** Whether it was ever saved. */
  begun: boolean
  /** Whether visitors see it in any language, though the original be a draft. */
  public: boolean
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
  change: StartChange
}

export interface EventSaved extends MyEventFull, ArticleSaved {
  /** Whether its text changed while it was being translated. */
  requeued: boolean
}

const isId = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 0
const isIds = (value: unknown) => Array.isArray(value) && value.every(isId)

/** From the browser's storage. */
export function isEventDraft(value: unknown): value is EventDraft {
  if (!value || typeof value !== 'object') return false
  const it = value as Record<string, unknown>
  return (
    TEXTS.every((name) => typeof it[name] === 'string') &&
    ATTENDANCES.some((attendance) => attendance === it.attendance) &&
    (typeof it.price === 'string' || Number.isFinite(it.price)) &&
    isId(it.series) &&
    isIds(it.organizers) &&
    STATUSES.some((status) => status === it.status) &&
    isIds(it.press)
  )
}

export function isEventDetails(value: unknown): value is EventDetails {
  return isEventDraft(value) && typeof value.price === 'number'
}

/** Whether both say the same; articles have no details. */
export function sameDetails(a?: EventDraft, b?: EventDraft): boolean {
  if (!a || !b) return a === b
  const text = (it: EventDraft) =>
    JSON.stringify([
      it.attendance,
      String(it.price),
      it.series,
      it.organizers,
      it.status,
      it.press,
      ...TEXTS.map((name) => it[name]),
    ])
  return text(a) === text(b)
}

/** The save in a request body, or the name of the first field that is wrong. */
export function parseEventSave(
  body: Record<string, unknown>
): EventSave | string {
  const save = parseArticleSave(body)
  if (typeof save === 'string') return save
  if (!isEventDetails(body.details)) return 'details'
  const change = START_CHANGES.find((it) => it === (body.change ?? ''))
  if (change === undefined) return 'change'
  const { attendance, price, series, organizers, status, press } = body.details
  const others = { attendance, price, series, organizers, status, press }
  const details = others as EventDetails
  for (const name of TEXTS) details[name] = body.details[name]
  return { ...save, details, change }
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
  // An image, or something besides spaces at the beginning or after a tag.
  if (!/<img\s|(^|>)[^<]*[^<\s]/.test(content)) missing.push('text')
  if (!details.start) missing.push('start')
  if (!details.country && details.attendance !== 'online') {
    missing.push('country')
  }
  return missing
}

/**
 * A price as typed, also with a comma; 0 for none, null when it is no price or
 * could be read as two: 1,000 is a thousand to some and one to others.
 */
export function parsePrice(typed: string | number): number | null {
  // As stored: a very small one would read 1e-7 as text.
  if (typeof typed === 'number') {
    return Number.isFinite(typed) && typed >= 0 ? typed : null
  }
  const text = typed.trim().replace(',', '.')
  if (text === '') return 0
  return /^\d+(\.\d+)?$/.test(text) && !/\.\d{3}$/.test(text)
    ? Number(text)
    : null
}

export type EventProblem = MissingPart | 'end' | 'link' | 'price' | 'change'

/** What is wrong with an event as written, or missing for it to go public. */
export function eventProblems(
  title: string,
  content: string,
  details: EventDraft,
  toBePublic: boolean
): EventProblem[] {
  const { start, end, registration_url: link } = details
  const problems: EventProblem[] = toBePublic
    ? missingForPublishing(title, content, details)
    : []
  if (start && end && end < start) problems.push('end')
  if (link.trim() && !isHttpUrl(link.trim())) problems.push('link')
  if (parsePrice(details.price) === null) problems.push('price')
  return problems
}
