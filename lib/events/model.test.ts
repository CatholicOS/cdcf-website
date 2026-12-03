import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  WPEventNode,
  WPEventOrganizerNode,
  WPEventSeriesNode,
  WPEventShared,
  WPPressArticle,
} from '../wordpress/types'
import {
  splitEvents,
  toEventSeriesView,
  toEventView,
  type EventView,
} from './model'

interface SharedOpts {
  start?: string
  end?: string | null
  tz?: string
  organizers?: WPEventOrganizerNode[]
  press?: WPPressArticle[]
  series?: { slug: string; title: string } | null
}

function shared(o: SharedOpts = {}): WPEventShared {
  return {
    eventStart: o.start ?? '2026-11-07T09:00:00+00:00',
    eventEnd: o.end ?? null,
    eventTimezone: [o.tz ?? 'Europe/Rome'],
    eventAttendance: ['in_person'],
    eventStreetAddress: null,
    eventPostalCode: null,
    eventRegion: null,
    eventCountry: ['IT'],
    eventStatus: ['scheduled'],
    eventPreviousStart: null,
    eventRegistrationUrl: null,
    eventPrice: null,
    eventPriceCurrency: ['EUR'],
    eventSeries: o.series ? { nodes: [{ translation: o.series }] } : null,
    eventOrganizers: o.organizers ? { nodes: o.organizers } : null,
    eventPress: o.press ? { nodes: o.press } : null,
  }
}

/** toEventView for a node the test expects to convert. */
function view(n: Parameters<typeof toEventView>[0]): EventView {
  const v = toEventView(n)
  if (!v) throw new Error('expected an event view')
  return v
}

function node(
  opts: {
    local?: {
      title?: string
      city?: string
      slug?: string
      writeup?: string | null
    }
    own?: SharedOpts
    english?: SharedOpts | null
  } = {}
): WPEventNode {
  const { local = {}, own = {}, english = {} } = opts
  return {
    databaseId: 838,
    slug: local.slug ?? 'hackathon',
    title: local.title ?? 'Hackathon',
    content: '<p>Body</p>',
    excerpt: '<p>Short</p>',
    featuredImage: null,
    eventFields: {
      ...shared(own),
      eventVenueName: 'Venue',
      eventCity: local.city ?? 'Rome',
      eventHighlights: null,
      eventWriteup: local.writeup ?? null,
    },
    english: english === null ? null : { eventFields: shared(english) },
  }
}

const partner = (title: string): WPEventOrganizerNode => ({
  partner: {
    title,
    featuredImage: null,
    partnerFields: { partnerUrl: `https://${title.toLowerCase()}.org` },
  },
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('toEventView', () => {
  it('takes shared fields from the English sibling and text from the local post', () => {
    const v = view(
      node({
        local: { title: 'Hackathon a Roma', city: 'Roma' },
        own: { start: '2026-11-07 09:00:00', tz: 'Europe/Rome' },
        english: { start: '2026-11-07 10:00:00', tz: 'Europe/Rome' },
      })
    )
    expect(v.title).toBe('Hackathon a Roma')
    expect(v.city).toBe('Roma')
    expect(v.start.toISOString()).toBe('2026-11-07T09:00:00.000Z') // from English 10:00 CET
    expect(v.timeZone).toBe('Europe/Rome')
    expect(v.currency).toBe('EUR')
    expect(v.price).toBe(0)
    expect(v.attendance).toBe('in_person')
    expect(v.status).toBe('scheduled')
  })

  it('falls back to its own shared fields without an English sibling', () => {
    const v = view(
      node({
        own: { start: '2026-11-07T10:00:00+00:00', tz: 'America/Denver' },
        english: null,
      })
    )
    expect(v.start.toISOString()).toBe('2026-11-07T17:00:00.000Z')
    expect(v.timeZone).toBe('America/Denver')
  })

  it('defaults end to start', () => {
    const v = view(node({ english: { end: null } }))
    expect(v.end.getTime()).toBe(v.start.getTime())
  })

  it('reads the end from the English sibling when set', () => {
    const v = view(node({ english: { end: '2026-11-07T17:00:00+00:00' } }))
    expect(v.end.toISOString()).toBe('2026-11-07T16:00:00.000Z')
  })

  it('clamps an end before the start to the start, warning once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const v = view(
      node({
        english: {
          start: '2026-11-07T17:00:00+00:00',
          end: '2026-11-07T09:00:00+00:00',
        },
      })
    )
    expect(v.start.toISOString()).toBe('2026-11-07T16:00:00.000Z')
    expect(v.end.getTime()).toBe(v.start.getTime())
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('does not warn when the end equals the start', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    view(
      node({
        english: {
          start: '2026-11-07T09:00:00+00:00',
          end: '2026-11-07T09:00:00+00:00',
        },
      })
    )
    expect(warn).not.toHaveBeenCalled()
  })

  it('drops an event whose time cannot be computed', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(toEventView(node({ english: { tz: 'Bad/Zone' } }))).toBeNull()
    expect(err).toHaveBeenCalledTimes(1)
  })

  it('names an academic organizer "{department}, {university}"', () => {
    const v = view(
      node({
        english: {
          organizers: [
            {
              academic: {
                title: 'CUA',
                slug: 'catholic-university-of-america-leonum-institute',
                collaborationFields: {
                  collabUniversity: 'Catholic University of America',
                  collabDepartment: 'Leonum Institute',
                  collabWebsiteUrl: 'https://leonum.org',
                },
              },
            },
          ],
        },
      })
    )
    expect(v.organizers).toEqual([
      {
        kind: 'academic',
        name: 'Leonum Institute, Catholic University of America',
        slug: 'catholic-university-of-america-leonum-institute',
        websiteUrl: 'https://leonum.org',
      },
    ])
  })

  it('names an academic organizer without a department by its university', () => {
    const v = view(
      node({
        english: {
          organizers: [
            {
              academic: {
                title: 'X',
                slug: 'x',
                collaborationFields: {
                  collabUniversity: 'Pontifical University',
                  collabDepartment: null,
                  collabWebsiteUrl: null,
                },
              },
            },
          ],
        },
      })
    )
    expect(v.organizers[0]).toMatchObject({ name: 'Pontifical University' })
  })

  it('keeps organizer and press order and drops untranslated (null) organizers', () => {
    const press = (id: number, date: string): WPPressArticle => ({
      databaseId: id,
      title: `Headline ${id}`,
      pressArticleFields: {
        pressOutlet: 'EWTN News',
        pressUrl: `https://example.org/${id}`,
        pressLanguage: ['it'],
        pressDate: date,
      },
    })
    const v = view(
      node({
        english: {
          organizers: [
            partner('Beta'),
            { partner: null },
            { academic: null },
            partner('Alpha'),
          ],
          press: [
            press(2, '2026-11-08T00:00:00+00:00'),
            press(1, '2026-11-09'),
          ],
        },
      })
    )
    expect(v.organizers).toEqual([
      {
        kind: 'partner',
        name: 'Beta',
        url: 'https://beta.org',
        logo: null,
      },
      {
        kind: 'partner',
        name: 'Alpha',
        url: 'https://alpha.org',
        logo: null,
      },
    ])
    expect(v.press).toEqual([
      {
        id: 2,
        headline: 'Headline 2',
        outlet: 'EWTN News',
        url: 'https://example.org/2',
        language: 'it',
        date: '2026-11-08',
      },
      {
        id: 1,
        headline: 'Headline 1',
        outlet: 'EWTN News',
        url: 'https://example.org/1',
        language: 'it',
        date: '2026-11-09',
      },
    ])
  })

  it('reads the page-language series from the English sibling', () => {
    const v = view(
      node({ english: { series: { slug: 'serie', title: 'Serie' } } })
    )
    expect(v.series).toEqual({ slug: 'serie', title: 'Serie' })
    expect(view(node()).series).toBeNull()
  })
})

describe('toEventView write-up', () => {
  it('reads the write-up from the page-language post', () => {
    const v = view(node({ local: { writeup: '<p>Over 60 came.</p>' } }))
    expect(v.writeupHtml).toBe('<p>Over 60 came.</p>')
  })

  it('treats a missing or blank write-up as none', () => {
    expect(view(node()).writeupHtml).toBeNull()
    expect(view(node({ local: { writeup: '' } })).writeupHtml).toBeNull()
    expect(
      view(node({ local: { writeup: '<p>&nbsp;</p>\n<p> </p>' } })).writeupHtml
    ).toBeNull()
  })
})

describe('splitEvents', () => {
  it('splits upcoming ascending and past descending', () => {
    const ev = (slug: string, start: string) =>
      toEventView(node({ local: { slug }, english: { start } })) as EventView
    const now = new Date('2026-11-10T12:00:00Z')
    const past1 = ev('past-1', '2026-10-01 09:00:00')
    const past2 = ev('past-2', '2026-11-01 09:00:00')
    const up1 = ev('up-1', '2026-12-01 09:00:00')
    const up2 = ev('up-2', '2027-01-01 09:00:00')
    const { upcoming, past } = splitEvents([up2, past1, up1, past2], now)
    expect(upcoming.map((e) => e.slug)).toEqual(['up-1', 'up-2'])
    expect(past.map((e) => e.slug)).toEqual(['past-2', 'past-1'])
  })
})

describe('toEventSeriesView', () => {
  it('takes organizers from the English sibling and keeps the given events', () => {
    const series: WPEventSeriesNode = {
      databaseId: 900,
      slug: 'serie',
      title: 'Serie',
      content: '<p>About</p>',
      excerpt: null,
      featuredImage: null,
      eventSeriesFields: { seriesOrganizers: { nodes: [partner('Own')] } },
      english: {
        eventSeriesFields: { seriesOrganizers: { nodes: [partner('En')] } },
      },
    }
    const events = [view(node())]
    const v = toEventSeriesView(series, events)
    expect(v).toMatchObject({
      id: 900,
      slug: 'serie',
      title: 'Serie',
      contentHtml: '<p>About</p>',
      excerpt: '',
      image: null,
      events,
    })
    expect(v.organizers.map((o) => o.name)).toEqual(['En'])
    expect(
      toEventSeriesView({ ...series, english: null }, []).organizers[0].name
    ).toBe('Own')
  })
})
