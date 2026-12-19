import { describe, expect, it, vi } from 'vitest'
import {
  languageName,
  loadMergedPage,
  mergeEntries,
  noticeCount,
  noticeHref,
  type NoticeEntry,
} from './notices'
import type { Notification } from '@/lib/activity-api'
import type { InboxItem } from '@/lib/review-types'

const notice = (id: number, createdAt: string): Notification => ({
  id,
  kind: 'translation_failed',
  postId: 4,
  data: { title: 'T', link: 'https://example.org/t', lang: 'de' },
  createdAt,
  read: false,
})

const review = (event_id: number, created_at: string): InboxItem => ({
  event_id,
  type: 'reply_posted',
  kind: 'submission',
  project: { id: 40, title: 'Liturgy Helper' },
  actor: { id: 8, name: 'Fr. A' },
  entry_id: 5,
  data: {},
  created_at,
  read: false,
  to_you: false,
})

const ids = (entries: NoticeEntry[]) =>
  entries.map((e) =>
    e.source === 'review' ? `r${e.item.event_id}` : `n${e.notice.id}`
  )

describe('mergeEntries', () => {
  it('puts both kinds in one list, newest first', () => {
    const merged = mergeEntries(
      [
        review(1, '2026-12-18 10:00:00.000000'),
        review(2, '2026-12-18 08:00:00'),
      ],
      [notice(7, '2026-12-18 09:00:00.5'), notice(8, '2026-12-18 11:00:00')]
    )
    expect(ids(merged)).toEqual(['n8', 'r1', 'n7', 'r2'])
  })
})

describe('loadMergedPage', () => {
  const pages = (all: NoticeEntry[], size: number) =>
    vi.fn(async (page: number) => ({
      entries: all.slice((page - 1) * size, page * size),
      hasMore: all.length > page * size,
    }))
  const at = (n: number): NoticeEntry => ({
    source: 'notice',
    at: n,
    notice: notice(n, ''),
  })

  it('returns the requested slice of the merged list', async () => {
    const a = pages([at(10), at(8), at(6), at(4)], 2)
    const b = pages([at(9), at(7), at(5)], 2)
    const page2 = await loadMergedPage(2, 2, [a, b])
    expect(page2.entries.map((e) => e.at)).toEqual([8, 7])
    expect(page2.hasMore).toBe(true)
    const page4 = await loadMergedPage(4, 2, [a, b])
    expect(page4.entries.map((e) => e.at)).toEqual([4])
    expect(page4.hasMore).toBe(false)
  })

  it('stops at an empty page that claims more', async () => {
    const stuck = vi.fn(async () => ({ entries: [], hasMore: true }))
    const page = await loadMergedPage(3, 2, [stuck])
    expect(stuck).toHaveBeenCalledTimes(1)
    expect(page.entries).toEqual([])
  })
})

describe('noticeHref', () => {
  it('accepts http and https addresses only', () => {
    expect(noticeHref('https://example.org/a')).toBe('https://example.org/a')
    expect(noticeHref('http://localhost:3000/a')).toBe(
      'http://localhost:3000/a'
    )
    expect(noticeHref('javascript:alert(1)')).toBeNull()
    expect(noticeHref('')).toBeNull()
    expect(noticeHref(undefined)).toBeNull()
  })
})

describe('languageName', () => {
  it('names a language in the page locale', () => {
    expect(languageName('de', 'en')).toBe('German')
    expect(languageName('de', 'it')).toBe('tedesco')
  })
  it('falls back to the code', () => {
    expect(languageName('', 'en')).toBe('')
  })
})

describe('noticeCount', () => {
  it('prefers a count, else the number of languages', () => {
    expect(noticeCount({ count: 3 })).toBe(3)
    expect(noticeCount({ languages: ['it', 'es', 'fr', 'pt', 'de'] })).toBe(5)
    expect(noticeCount({})).toBe(0)
  })
})
