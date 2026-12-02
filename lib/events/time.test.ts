import { describe, expect, it } from 'vitest'
import {
  formatEventWhen,
  formatShortDate,
  isoWithOffset,
  isUpcoming,
  wallTimeToInstant,
} from './time'

describe('wallTimeToInstant', () => {
  it('reads Rome wall time in winter (CET, +01:00)', () => {
    expect(
      wallTimeToInstant('2026-11-07 09:00:00', 'Europe/Rome').toISOString()
    ).toBe('2026-11-07T08:00:00.000Z')
  })
  it('ignores an offset WPGraphQL appends', () => {
    expect(
      wallTimeToInstant(
        '2026-11-07T09:00:00+00:00',
        'Europe/Rome'
      ).toISOString()
    ).toBe('2026-11-07T08:00:00.000Z')
  })
  it('ignores a trailing Z', () => {
    expect(
      wallTimeToInstant('2026-11-07T09:00:00Z', 'Europe/Rome').toISOString()
    ).toBe('2026-11-07T08:00:00.000Z')
  })
  it('handles the US spring-forward day', () => {
    expect(
      wallTimeToInstant('2027-03-14 09:00', 'America/Denver').toISOString()
    ).toBe('2027-03-14T15:00:00.000Z')
  })
  it('maps a time that does not exist (02:30 on spring-forward) forward, like Temporal "compatible"', () => {
    expect(
      wallTimeToInstant('2027-03-14 02:30', 'America/Denver').toISOString()
    ).toBe('2027-03-14T09:30:00.000Z')
  })
  it.each([
    ['Rome gap', '2027-03-28 02:30', 'Europe/Rome', '2027-03-28T01:30:00.000Z'],
    [
      'Rome overlap',
      '2026-10-25 02:30',
      'Europe/Rome',
      '2026-10-25T00:30:00.000Z',
    ],
    [
      'Sydney gap',
      '2026-10-04 02:30',
      'Australia/Sydney',
      '2026-10-03T16:30:00.000Z',
    ],
    [
      'Sydney overlap',
      '2026-04-05 02:30',
      'Australia/Sydney',
      '2026-04-04T15:30:00.000Z',
    ],
    [
      'Denver overlap',
      '2026-11-01 01:30',
      'America/Denver',
      '2026-11-01T07:30:00.000Z',
    ],
  ])('resolves DST edge: %s', (_n, wall, zone, iso) => {
    expect(wallTimeToInstant(wall, zone).toISOString()).toBe(iso)
  })
  it('throws on an unknown zone or malformed value', () => {
    expect(() => wallTimeToInstant('2026-11-07 09:00', 'Mars/Olympus')).toThrow(
      RangeError
    )
    expect(() => wallTimeToInstant('7 Nov 2026', 'Europe/Rome')).toThrow(
      RangeError
    )
  })
})

describe('isoWithOffset', () => {
  it('formats with offset', () => {
    expect(isoWithOffset(new Date('2026-11-07T08:00:00Z'), 'Europe/Rome')).toBe(
      '2026-11-07T09:00:00+01:00'
    )
    expect(
      isoWithOffset(new Date('2027-03-14T15:00:00Z'), 'America/Denver')
    ).toBe('2027-03-14T09:00:00-06:00')
  })
})

describe('isUpcoming', () => {
  it('is past at exactly the end instant', () => {
    const end = new Date('2026-11-07T16:00:00Z')
    expect(isUpcoming({ end }, new Date(end.getTime() - 1))).toBe(true)
    expect(isUpcoming({ end }, end)).toBe(false)
  })
})

describe('formatEventWhen', () => {
  it('formats a same-day range in the event zone', () => {
    const s = formatEventWhen(
      {
        start: new Date('2026-11-07T08:00:00Z'),
        end: new Date('2026-11-07T16:00:00Z'),
        timeZone: 'Europe/Rome',
      },
      'en'
    )
    expect(s).toContain('7')
    expect(s).toContain('Nov')
    expect(s).toContain('2026')
    expect(s).toMatch(/9:00/)
    expect(s).toMatch(/5:00|17:00/)
    expect(s).toMatch(/CET|GMT\+1/)
  })
  it('formats a multi-day range with both dates', () => {
    const s = formatEventWhen(
      {
        start: wallTimeToInstant('2027-01-09 10:00', 'America/New_York'),
        end: wallTimeToInstant('2027-01-10 16:00', 'America/New_York'),
        timeZone: 'America/New_York',
      },
      'en'
    )
    expect(s).toContain('9')
    expect(s).toContain('10')
    expect(s).toContain('Jan')
    expect(s).toContain('2027')
    expect(s).toMatch(/10:00/)
    expect(s).toMatch(/4:00/)
  })
})

describe('formatShortDate', () => {
  it('formats a bare date', () => {
    const s = formatShortDate('2026-11-08', 'en')
    expect(s).toContain('8')
    expect(s).toContain('Nov')
    expect(s).toContain('2026')
  })
  it('uses only the date part of a WPGraphQL datetime', () => {
    expect(formatShortDate('2026-11-08T00:00:00+00:00', 'en')).toBe(
      formatShortDate('2026-11-08', 'en')
    )
  })
  it('throws on a malformed date', () => {
    expect(() => formatShortDate('nope', 'en')).toThrow(RangeError)
  })
})
