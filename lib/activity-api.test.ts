import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from 'vitest'
import type { Session } from 'next-auth'

vi.mock('@/lib/auth-utils', () => ({ getAccessToken: vi.fn() }))

import { getAccessToken } from '@/lib/auth-utils'
import {
  fetchActivity,
  fetchJobHistory,
  fetchNotificationCount,
  fetchNotifications,
  markNotificationsRead,
  retryTranslation,
} from './activity-api'

const session = { user: { email: 'a@example.org' } } as unknown as Session
let fetchMock: Mock

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

beforeEach(() => {
  vi.resetAllMocks()
  process.env.WP_REST_URL = 'https://wp.example.org/wp-json/'
  ;(getAccessToken as unknown as Mock).mockReturnValue('tok')
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('activity-api', () => {
  it('fetches and camelCases the snapshot', async () => {
    fetchMock.mockResolvedValue(
      ok({
        role: 'admin',
        user_id: 3,
        generated_at: 1797627513.25,
        items: [
          {
            original_id: 1,
            post_type: 'post',
            title: 'T',
            link: 'https://x/',
            round_started_at: 9,
            languages: [
              {
                lang: 'it',
                post_id: 2,
                status: 'retrying',
                step: 1,
                steps: 4,
                step_at: 8,
                attempt: 2,
                error: 'e',
              },
            ],
          },
        ],
        jobs: [
          {
            job_id: 'a',
            job_type: 'x',
            status: 'queued',
            created_at: 1,
            updated_at: 2,
          },
        ],
      })
    )
    const snap = await fetchActivity(session)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://wp.example.org/wp-json/cdcf/v1/activity')
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' })
    expect(snap).toEqual({
      role: 'admin',
      userId: 3,
      generatedAt: 1797627513.25,
      items: [
        {
          originalId: 1,
          postType: 'post',
          title: 'T',
          link: 'https://x/',
          roundStartedAt: 9,
          languages: [
            {
              lang: 'it',
              postId: 2,
              status: 'retrying',
              step: 1,
              steps: 4,
              stepAt: 8,
              attempt: 2,
              error: 'e',
            },
          ],
        },
      ],
      jobs: [
        {
          jobId: 'a',
          jobType: 'x',
          status: 'queued',
          createdAt: 1,
          updatedAt: 2,
        },
      ],
    })
  })

  it('passes the abort signal on to WordPress', async () => {
    fetchMock.mockResolvedValue(ok({ role: 'none', user_id: 0, items: [] }))
    const controller = new AbortController()
    await fetchActivity(session, controller.signal)
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal)
  })

  it('defaults missing jobs to an empty list', async () => {
    fetchMock.mockResolvedValue(ok({ role: 'none', user_id: 0, items: [] }))
    const snap = await fetchActivity(session)
    expect(snap.jobs).toEqual([])
    // An older WordPress without the field: every buffered event is newer.
    expect(snap.generatedAt).toBe(0)
  })

  it('posts a retry and returns the language queued', async () => {
    // WordPress answers with the language it queued again.
    fetchMock.mockResolvedValue(ok({ post_id: 5, queued: 'es' }))
    const queued: { postId: number; queued: string } = await retryTranslation(
      session,
      5,
      3
    )
    expect(queued).toEqual({ postId: 5, queued: 'es' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://wp.example.org/wp-json/cdcf/v1/activity/retry')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ post_id: 5, original_id: 3 })
  })

  it('lists notifications with query and maps fields', async () => {
    fetchMock.mockResolvedValue(
      ok({
        items: [
          {
            id: 1,
            kind: 'translation_failed',
            post_id: 4,
            data: { a: 1 },
            created_at: '2026-12-18 09:00:00.000000',
            read: false,
          },
        ],
        unread: 1,
        has_more: true,
      })
    )
    const page = await fetchNotifications(session, { page: 2, unread: true })
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://wp.example.org/wp-json/cdcf/v1/notifications?page=2&unread=1'
    )
    expect(page).toEqual({
      items: [
        {
          id: 1,
          kind: 'translation_failed',
          postId: 4,
          data: { a: 1 },
          createdAt: '2026-12-18 09:00:00.000000',
          read: false,
        },
      ],
      unread: 1,
      hasMore: true,
    })
    fetchMock.mockResolvedValue(ok({ items: [], unread: 0, has_more: false }))
    await fetchNotifications(session, {})
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://wp.example.org/wp-json/cdcf/v1/notifications'
    )
  })

  it('reads the count and marks read', async () => {
    fetchMock.mockResolvedValueOnce(ok({ unread: 3 }))
    await expect(fetchNotificationCount(session)).resolves.toEqual({
      unread: 3,
    })
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://wp.example.org/wp-json/cdcf/v1/notifications/count'
    )
    fetchMock.mockResolvedValueOnce(ok({ unread: 0 }))
    await markNotificationsRead(session, { all: true })
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe(
      'https://wp.example.org/wp-json/cdcf/v1/notifications/read'
    )
    expect(JSON.parse(init.body)).toEqual({ all: true })
  })

  it('fetchJobHistory sends only the filters given', async () => {
    fetchMock.mockImplementation(async () =>
      ok({ entries: [], page: 2, has_more: false, types: [] })
    )
    await fetchJobHistory(session, { status: 'failed', page: 2 })
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://wp.example.org/wp-json/cdcf/v1/activity/history?status=failed&page=2'
    )
    await fetchJobHistory(session, {})
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://wp.example.org/wp-json/cdcf/v1/activity/history'
    )
  })

  it('fetchJobHistory maps the answer to camel case', async () => {
    fetchMock.mockResolvedValue(
      ok({
        entries: [
          {
            kind: 'translation',
            original_id: 7,
            post_type: 'post',
            title: 'T',
            link: 'https://x/',
            exists: true,
            status: 'failed',
            queued_at: 10,
            finished_at: 20,
            languages: [
              {
                lang: 'it',
                post_id: 8,
                status: 'failed',
                finished_at: 20,
                error: 'boom',
              },
            ],
          },
          {
            kind: 'job',
            job_id: 'j1',
            job_type: 'cdcf_review_email',
            status: 'completed',
            attempts: 1,
            queued_at: 5,
            finished_at: 6,
            error: '',
          },
        ],
        page: 1,
        has_more: true,
        types: ['cdcf_translation'],
      })
    )
    await expect(fetchJobHistory(session, {})).resolves.toEqual({
      entries: [
        {
          kind: 'translation',
          originalId: 7,
          postType: 'post',
          title: 'T',
          link: 'https://x/',
          exists: true,
          status: 'failed',
          queuedAt: 10,
          finishedAt: 20,
          languages: [
            {
              lang: 'it',
              postId: 8,
              status: 'failed',
              finishedAt: 20,
              error: 'boom',
            },
          ],
        },
        {
          kind: 'job',
          jobId: 'j1',
          jobType: 'cdcf_review_email',
          status: 'completed',
          attempts: 1,
          queuedAt: 5,
          finishedAt: 6,
          error: '',
        },
      ],
      page: 1,
      hasMore: true,
      types: ['cdcf_translation'],
    })
  })
})
