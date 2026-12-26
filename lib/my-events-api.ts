import 'server-only'
import type { Session } from 'next-auth'
import { wpRequest } from '@/lib/review-api'
import type { ArticleImage } from '@/lib/my-articles'
import type {
  EventOptions,
  EventSave,
  EventSaved,
  MyEventFull,
  MyEventList,
} from '@/lib/my-events'

const BASE = '/cdcf/v1/my-events'

/** The caller's own events, or everyone's, which only editors may see. */
export function fetchMyEvents(
  session: Session | null,
  page = 1,
  scope: 'mine' | 'all' = 'mine'
): Promise<MyEventList> {
  return wpRequest(session, `${BASE}?page=${page}&scope=${scope}`)
}

export function fetchEventOptions(
  session: Session | null,
  lang: string
): Promise<EventOptions> {
  const query = new URLSearchParams({ lang })
  return wpRequest(session, `${BASE}/options?${query}`)
}

export function createMyEvent(
  session: Session | null,
  lang: string
): Promise<{ id: number }> {
  return wpRequest(session, BASE, { method: 'POST', json: { lang } })
}

export function fetchMyEvent(
  session: Session | null,
  id: number
): Promise<MyEventFull> {
  return wpRequest(session, `${BASE}/${id}`)
}

export function saveMyEvent(
  session: Session | null,
  id: number,
  save: EventSave
): Promise<EventSaved> {
  return wpRequest(session, `${BASE}/${id}`, { method: 'PATCH', json: save })
}

export function deleteMyEvent(
  session: Session | null,
  id: number,
  version: string
): Promise<{ deleted: boolean }> {
  const query = new URLSearchParams({ version })
  return wpRequest(session, `${BASE}/${id}?${query}`, { method: 'DELETE' })
}

export function uploadEventImage(
  session: Session | null,
  id: number,
  form: FormData
): Promise<ArticleImage> {
  return wpRequest(session, `${BASE}/${id}/images`, {
    method: 'POST',
    body: form,
  })
}
