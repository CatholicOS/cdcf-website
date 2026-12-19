/**
 * The bell's and the notices page's one list: review notices (council and
 * Board members) and general notices (translations), newest first. No
 * 'use client': used by the bell (client) and the page (server) alike.
 */
import type { Notification } from '@/lib/activity-api'
import type { InboxItem } from '@/lib/review-types'
import { parseWpGmt } from '@/lib/review-ui'

export type NoticeEntry =
  | { source: 'review'; at: number; item: InboxItem }
  | { source: 'notice'; at: number; notice: Notification }

/** Milliseconds; 0 for a date that cannot be read, which sorts it last. */
function time(value: unknown): number {
  if (typeof value !== 'string' || value === '') return 0
  const ms = parseWpGmt(value).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

export const reviewEntry = (item: InboxItem): NoticeEntry => ({
  source: 'review',
  at: time(item.created_at),
  item,
})

export const noticeEntry = (notice: Notification): NoticeEntry => ({
  source: 'notice',
  at: time(notice.createdAt),
  notice,
})

/** Newest first; entries of the same moment keep their order. */
export function sortEntries(entries: NoticeEntry[]): NoticeEntry[] {
  return [...entries].sort((a, b) => b.at - a.at)
}

export function mergeEntries(
  review: InboxItem[],
  notices: Notification[]
): NoticeEntry[] {
  return sortEntries([...review.map(reviewEntry), ...notices.map(noticeEntry)])
}

export type EntrySource = (
  page: number
) => Promise<{ entries: NoticeEntry[]; hasMore: boolean }>

/**
 * Page `page` (of `size`) of the merged list of several paged sources,
 * each newest first. Reads each source's pages until it holds `page * size`
 * entries or has no more, so that the slice is exact.
 */
export async function loadMergedPage(
  page: number,
  size: number,
  sources: EntrySource[]
): Promise<{ entries: NoticeEntry[]; hasMore: boolean }> {
  const need = page * size
  const lists = await Promise.all(
    sources.map(async (load) => {
      const entries: NoticeEntry[] = []
      let more = true
      for (let p = 1; more && entries.length < need; p++) {
        const result = await load(p)
        entries.push(...result.entries)
        // A page with nothing on it ends the source whatever it claims.
        more = result.hasMore && result.entries.length > 0
      }
      return { entries, more }
    })
  )
  const merged = sortEntries(lists.flatMap((l) => l.entries))
  return {
    entries: merged.slice((page - 1) * size, need),
    hasMore: merged.length > need || lists.some((l) => l.more),
  }
}

/** The notice's link, when it is a web address; anything else is dropped. */
export function noticeHref(link: unknown): string | null {
  if (typeof link !== 'string' || link === '') return null
  try {
    const url = new URL(link)
    return url.protocol === 'https:' || url.protocol === 'http:' ? link : null
  } catch {
    return null
  }
}

/** A language's name in the page's language ("German" for `de` in `en`). */
export function languageName(lang: string, locale: string): string {
  if (!lang) return ''
  try {
    return (
      new Intl.DisplayNames([locale], { type: 'language' }).of(lang) ?? lang
    )
  } catch {
    return lang
  }
}

/** How many languages a completion notice names. */
export function noticeCount(data: Record<string, unknown>): number {
  if (typeof data.count === 'number') return data.count
  return Array.isArray(data.languages) ? data.languages.length : 0
}
