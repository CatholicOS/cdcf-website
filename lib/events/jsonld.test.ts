import { describe, expect, it } from 'vitest'
import { buildEventJsonLd } from './jsonld'
import type { EventView } from './model'

const base: EventView = {
  id: 1,
  slug: 'rome',
  title: 'CDCF + EvLab Hackathon @ BAIF: From Roadmap to Practice',
  excerpt: '<p>A day of <strong>building</strong>.</p>',
  contentHtml: '',
  image: { sourceUrl: 'https://cms.example.org/rome.jpg', altText: 'Rome' },
  start: new Date('2026-11-07T08:00:00Z'),
  end: new Date('2026-11-07T16:00:00Z'),
  timeZone: 'Europe/Rome',
  previousStart: null,
  attendance: 'in_person',
  status: 'scheduled',
  venueName: 'Pontifical University of the Holy Cross',
  streetAddress: "Piazza di Sant'Apollinare 49",
  postalCode: '00186',
  city: 'Rome',
  region: 'RM',
  country: 'IT',
  registrationUrl: 'https://luma.com/rerimg61',
  price: 0,
  currency: 'EUR',
  hasWriteup: false,
  highlights: null,
  series: null,
  organizers: [
    {
      kind: 'partner',
      name: 'Evangelization Lab',
      url: 'https://evangelizationlab.com/',
      logo: null,
    },
    {
      kind: 'academic',
      name: 'Leonum Institute, CUA',
      slug: 'leonum',
      websiteUrl: 'https://leonum.example.edu/',
    },
    { kind: 'partner', name: 'BAIF', url: 'https://www.baif.ai/', logo: null },
  ],
  press: [],
}

const denver: EventView = {
  ...base,
  id: 2,
  slug: 'denver',
  start: new Date('2027-03-10T16:00:00Z'),
  end: new Date('2027-03-10T23:00:00Z'),
  timeZone: 'America/Denver',
  venueName: 'Denver Hall',
  city: 'Denver',
  region: 'CO',
  country: 'US',
  registrationUrl: 'https://luma.com/denver',
  price: 25,
  currency: 'USD',
}

const opts = {
  locale: 'en',
  pageUrl: 'https://site.example.org/events/rome',
  siteUrl: 'https://site.example.org',
  now: new Date('2026-12-02T00:00:00Z'),
}

describe('buildEventJsonLd', () => {
  it('has the required properties with offsets', () => {
    const j = buildEventJsonLd(base, opts)
    expect(j['@context']).toBe('https://schema.org')
    expect(j['@type']).toBe('Event')
    expect(j.name).toBe(
      'CDCF + EvLab Hackathon @ BAIF: From Roadmap to Practice'
    )
    expect(j.startDate).toBe('2026-11-07T09:00:00+01:00')
    expect(j.endDate).toBe('2026-11-07T17:00:00+01:00')
    expect(j.location).toEqual({
      '@type': 'Place',
      name: 'Pontifical University of the Holy Cross',
      address: {
        '@type': 'PostalAddress',
        streetAddress: "Piazza di Sant'Apollinare 49",
        postalCode: '00186',
        addressLocality: 'Rome',
        addressRegion: 'RM',
        addressCountry: 'IT',
      },
    })
    expect(j.eventStatus).toBe('https://schema.org/EventScheduled')
    expect(j.eventAttendanceMode).toBe(
      'https://schema.org/OfflineEventAttendanceMode'
    )
    expect(j.inLanguage).toBe('en')
    expect(j.description).toBe('A day of building.')
    expect(j.image).toBe('https://cms.example.org/rome.jpg')
  })

  it('lists CDCF first, then co-organizers in order', () => {
    const org = buildEventJsonLd(base, opts).organizer as Record<
      string,
      unknown
    >[]
    expect(org).toEqual([
      {
        '@type': 'Organization',
        name: 'Catholic Digital Commons Foundation',
        url: 'https://site.example.org',
      },
      {
        '@type': 'Organization',
        name: 'Evangelization Lab',
        url: 'https://evangelizationlab.com/',
      },
      {
        '@type': 'Organization',
        name: 'Leonum Institute, CUA',
        url: 'https://leonum.example.edu/',
      },
      {
        '@type': 'Organization',
        name: 'BAIF',
        url: 'https://www.baif.ai/',
      },
    ])
  })

  it('falls back to the collaboration page when an academic has no website', () => {
    const ev = {
      ...base,
      organizers: [
        {
          kind: 'academic' as const,
          name: 'X',
          slug: 'x',
          websiteUrl: null,
        },
      ],
    }
    const org = buildEventJsonLd(ev, { ...opts, locale: 'it' })
      .organizer as Record<string, unknown>[]
    expect(org[1].url).toBe(
      'https://site.example.org/it/academic-collaborations/x'
    )
  })

  it('omits offers once past', () =>
    expect(buildEventJsonLd(base, opts)).not.toHaveProperty('offers'))

  it('includes offers while upcoming', () => {
    const j = buildEventJsonLd(denver, opts)
    expect(j.offers).toEqual({
      '@type': 'Offer',
      url: 'https://luma.com/denver',
      price: 25,
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    })
    expect(j.startDate).toBe('2027-03-10T09:00:00-07:00')
  })

  it('omits offers when cancelled or postponed', () => {
    for (const status of ['cancelled', 'postponed'] as const) {
      const j = buildEventJsonLd({ ...denver, status }, opts)
      expect(j).not.toHaveProperty('offers')
    }
    expect(
      buildEventJsonLd({ ...denver, status: 'cancelled' }, opts).eventStatus
    ).toBe('https://schema.org/EventCancelled')
    expect(
      buildEventJsonLd({ ...denver, status: 'postponed' }, opts).eventStatus
    ).toBe('https://schema.org/EventPostponed')
  })

  it('omits offers for a non-http registration url', () => {
    const j = buildEventJsonLd(
      { ...denver, registrationUrl: 'javascript:alert(1)' },
      opts
    )
    expect(j).not.toHaveProperty('offers')
    expect(
      buildEventJsonLd({ ...denver, registrationUrl: null }, opts)
    ).not.toHaveProperty('offers')
  })

  it('adds previousStartDate only when rescheduled', () => {
    const prev = new Date('2027-03-03T16:00:00Z')
    const j = buildEventJsonLd(
      { ...denver, status: 'rescheduled', previousStart: prev },
      opts
    )
    expect(j.eventStatus).toBe('https://schema.org/EventRescheduled')
    expect(j.previousStartDate).toBe('2027-03-03T09:00:00-07:00')
    expect(
      buildEventJsonLd({ ...denver, previousStart: prev }, opts)
    ).not.toHaveProperty('previousStartDate')
    expect(
      buildEventJsonLd({ ...denver, status: 'rescheduled' }, opts)
    ).not.toHaveProperty('previousStartDate')
  })

  it('uses VirtualLocation for online, and Place + VirtualLocation for hybrid', () => {
    const online = buildEventJsonLd({ ...denver, attendance: 'online' }, opts)
    expect(online.eventAttendanceMode).toBe(
      'https://schema.org/OnlineEventAttendanceMode'
    )
    expect(online.location).toEqual({
      '@type': 'VirtualLocation',
      url: 'https://luma.com/denver',
    })
    const noUrl = buildEventJsonLd(
      { ...denver, attendance: 'online', registrationUrl: null },
      opts
    )
    expect(noUrl.location).toEqual({
      '@type': 'VirtualLocation',
      url: opts.pageUrl,
    })
    const hybrid = buildEventJsonLd({ ...denver, attendance: 'hybrid' }, opts)
    expect(hybrid.eventAttendanceMode).toBe(
      'https://schema.org/MixedEventAttendanceMode'
    )
    const loc = hybrid.location as Record<string, unknown>[]
    expect(loc).toHaveLength(2)
    expect(loc[0]['@type']).toBe('Place')
    expect(loc[1]).toEqual({
      '@type': 'VirtualLocation',
      url: 'https://luma.com/denver',
    })
  })

  it('drops empty address parts and omits image when there is none', () => {
    const j = buildEventJsonLd(
      {
        ...denver,
        image: null,
        streetAddress: null,
        postalCode: null,
        region: null,
      },
      opts
    )
    expect(j).not.toHaveProperty('image')
    expect(
      (j.location as { address: Record<string, unknown> }).address
    ).toEqual({
      '@type': 'PostalAddress',
      addressLocality: 'Denver',
      addressCountry: 'US',
    })
  })

  it('omits the address when no part of it is known', () => {
    const j = buildEventJsonLd(
      {
        ...denver,
        streetAddress: null,
        postalCode: null,
        city: null,
        region: null,
        country: null,
      },
      opts
    )
    expect(j.location).not.toHaveProperty('address')
    expect(j.location).toEqual({ '@type': 'Place', name: 'Denver Hall' })
  })

  it('decodes HTML entities in the description', () => {
    const j = buildEventJsonLd(
      {
        ...base,
        excerpt: '<p>Rome&#8217;s first &amp; best &#x2014; join us</p>',
      },
      opts
    )
    expect(j.description).toBe('Rome’s first & best — join us')
  })

  it('omits the description when the excerpt is empty', () => {
    const j = buildEventJsonLd({ ...base, excerpt: '<p> </p>' }, opts)
    expect(j).not.toHaveProperty('description')
  })

  it('leaves no markup when the excerpt holds encoded tags', () => {
    const j = buildEventJsonLd(
      { ...base, excerpt: '<p>&lt;script&gt;alert(1)&lt;/script&gt;Hi</p>' },
      opts
    )
    expect(j.description).not.toContain('<script')
    expect(j.description).toBe('alert(1)Hi')
  })
})
