// lib/wordpress/api-events.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./client', () => ({ wpQuery: vi.fn() }))

import {
  getEvent,
  getEvents,
  getEventSeries,
  getEventSeriesForSitemap,
  getEventsForSitemap,
} from './api'
import { wpQuery } from './client'
import type { WPEventNode } from './types'

const mockedQuery = vi.mocked(wpQuery)

afterEach(() => {
  vi.resetAllMocks()
  vi.restoreAllMocks()
})

function eventNode(
  slug: string,
  tz = 'Europe/Rome',
  seriesSlug: string | null = null
): WPEventNode {
  const shared = {
    eventStart: '2026-11-07T09:00:00+00:00',
    eventEnd: null,
    eventTimezone: [tz],
    eventAttendance: ['in_person'],
    eventHasWriteup: false,
    eventStreetAddress: null,
    eventPostalCode: null,
    eventRegion: null,
    eventCountry: ['IT'],
    eventStatus: ['scheduled'],
    eventPreviousStart: null,
    eventRegistrationUrl: null,
    eventPrice: null,
    eventPriceCurrency: ['USD'],
    eventSeries: seriesSlug
      ? { nodes: [{ translation: { slug: seriesSlug, title: 'S' } }] }
      : null,
    eventOrganizers: null,
    eventPress: null,
  }
  return {
    databaseId: 1,
    slug,
    title: slug,
    content: null,
    excerpt: null,
    featuredImage: null,
    eventFields: {
      ...shared,
      eventVenueName: null,
      eventCity: null,
      eventHighlights: null,
    },
    english: { eventFields: shared },
  }
}

describe('getEvents', () => {
  it('sends the filter and translation language codes', async () => {
    mockedQuery.mockResolvedValue({ events: { nodes: [] } })
    await getEvents('it')
    expect(mockedQuery).toHaveBeenCalledWith(expect.any(String), {
      language: 'IT',
      lang: 'IT',
      after: null,
    })
  })

  it('follows the cursor and combines the pages', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        events: {
          nodes: [eventNode('first')],
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
        },
      })
      .mockResolvedValueOnce({
        events: {
          nodes: [eventNode('second')],
          pageInfo: { hasNextPage: false, endCursor: 'c2' },
        },
      })
    const events = await getEvents('en')
    expect(events.map((e) => e.slug)).toEqual(['first', 'second'])
    expect(mockedQuery).toHaveBeenCalledTimes(2)
    expect(mockedQuery.mock.calls[1][1]).toEqual({
      language: 'EN',
      lang: 'EN',
      after: 'c1',
    })
  })

  it('stops after 20 pages even if the server keeps saying there are more', async () => {
    mockedQuery.mockResolvedValue({
      events: {
        nodes: [eventNode('again')],
        pageInfo: { hasNextPage: true, endCursor: 'same' },
      },
    })
    const events = await getEvents('en')
    expect(mockedQuery).toHaveBeenCalledTimes(20)
    expect(events).toHaveLength(20)
  })

  it('stops when a page has no cursor', async () => {
    mockedQuery.mockResolvedValue({
      events: {
        nodes: [eventNode('only')],
        pageInfo: { hasNextPage: true, endCursor: null },
      },
    })
    await getEvents('en')
    expect(mockedQuery).toHaveBeenCalledTimes(1)
  })

  it('maps nodes through toEventView and drops the nulls', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockedQuery.mockResolvedValue({
      events: { nodes: [eventNode('good'), eventNode('bad', 'Bad/Zone')] },
    })
    const events = await getEvents('en')
    expect(events.map((e) => e.slug)).toEqual(['good'])
    expect(events[0].start.toISOString()).toBe('2026-11-07T08:00:00.000Z')
  })

  it('returns [] and logs when wpQuery rejects', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockedQuery.mockRejectedValue(new Error('boom'))
    await expect(getEvents('en')).resolves.toEqual([])
    expect(err).toHaveBeenCalled()
  })
})

describe('getEvent', () => {
  it('returns null when event.translation is null', async () => {
    mockedQuery.mockResolvedValue({ event: { translation: null } })
    await expect(getEvent('x', 'it')).resolves.toBeNull()
    expect(mockedQuery).toHaveBeenCalledWith(expect.any(String), {
      slug: 'x',
      lang: 'IT',
    })
  })

  it('returns the page-language translation as a view', async () => {
    mockedQuery.mockResolvedValue({
      event: { translation: eventNode('hackathon-roma') },
    })
    const v = await getEvent('hackathon', 'it')
    expect(v?.slug).toBe('hackathon-roma')
  })
})

describe('getEventSeries', () => {
  it('lists only the page-language events of that series', async () => {
    mockedQuery.mockImplementation(async (query: string) => {
      if (query.includes('GetEventSeries(')) {
        return {
          eventSeries: {
            translation: {
              databaseId: 9,
              slug: 'serie',
              title: 'Serie',
              content: null,
              excerpt: null,
              featuredImage: null,
              eventSeriesFields: null,
              english: null,
            },
          },
        }
      }
      return {
        events: {
          nodes: [
            eventNode('in-series', 'Europe/Rome', 'serie'),
            eventNode('other', 'Europe/Rome', 'altra'),
            eventNode('none'),
          ],
        },
      }
    })
    const v = await getEventSeries('series', 'it')
    expect(v?.events.map((e) => e.slug)).toEqual(['in-series'])
  })

  it('returns null when the series has no translation', async () => {
    mockedQuery.mockResolvedValue({ eventSeries: { translation: null } })
    await expect(getEventSeries('x', 'it')).resolves.toBeNull()
  })
})

const sitemapNode = (slug: string) => ({
  slug,
  dateGmt: '2026-11-01T00:00:00',
  modifiedGmt: '2026-11-02T00:00:00',
  translations: [],
})

describe('getEventsForSitemap', () => {
  it('follows the cursor and combines the pages', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        events: {
          nodes: [sitemapNode('a')],
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
        },
      })
      .mockResolvedValueOnce({
        events: {
          nodes: [sitemapNode('b')],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      })
    const entries = await getEventsForSitemap('it', { tags: ['sitemap'] })
    expect(entries.map((e) => e.slug)).toEqual(['a', 'b'])
    expect(mockedQuery).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      { language: 'IT', after: 'c1' },
      { tags: ['sitemap'] }
    )
  })
})

describe('getEventSeriesForSitemap', () => {
  it('follows the cursor and combines the pages', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        eventSeriesItems: {
          nodes: [sitemapNode('s1')],
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
        },
      })
      .mockResolvedValueOnce({
        eventSeriesItems: {
          nodes: [sitemapNode('s2')],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      })
    const entries = await getEventSeriesForSitemap('en')
    expect(entries.map((e) => e.slug)).toEqual(['s1', 's2'])
    expect(mockedQuery).toHaveBeenCalledTimes(2)
  })
})
