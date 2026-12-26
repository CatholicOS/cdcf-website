import { describe, expect, it } from 'vitest'
import {
  eventProblems,
  missingForPublishing,
  parseEventSave,
  parsePrice,
  type EventDetails,
} from './my-events'

const details: EventDetails = {
  start: '2027-05-03 18:30:00',
  end: '',
  timezone: 'Europe/Rome',
  attendance: 'in_person',
  venue_name: 'Sala',
  street_address: '',
  postal_code: '',
  city: 'Roma',
  region: '',
  country: 'IT',
  registration_url: '',
  price: 0,
  currency: 'EUR',
  series: 0,
  organizers: [72],
  status: 'scheduled',
  previous_start: '',
  press: [74],
  highlights: '',
  writeup: '',
}
const body = {
  version: 'v',
  title: 'T',
  content: '<p>x</p>',
  excerpt: '',
  cover_id: 0,
}

describe('parseEventSave', () => {
  it('passes the details on, without unknown ones', () => {
    const save = parseEventSave({ ...body, details: { ...details, x: 1 } })
    expect(save).toMatchObject({ ...body, action: 'save' })
    expect(save).toHaveProperty('details', details)
  })

  it.each([
    undefined,
    [],
    { ...details, start: undefined },
    { ...details, price: '12' },
    { ...details, price: NaN },
    { ...details, attendance: 'maybe' },
    { ...details, series: 1.5 },
    { ...details, organizers: ['72'] },
    { ...details, press: undefined },
    { ...details, status: 'maybe' },
    { ...details, writeup: null },
  ])('refuses malformed details (%#)', (wrong) => {
    expect(parseEventSave({ ...body, details: wrong })).toBe('details')
  })

  it('passes on why the start changes', () => {
    const parse = (change?: unknown) =>
      parseEventSave({ ...body, details, change })
    expect(parse()).toHaveProperty('change', '')
    expect(parse('correction')).toHaveProperty('change', 'correction')
    expect(parse('rescheduled')).toHaveProperty('change', 'rescheduled')
    expect(parse('moved')).toBe('change')
  })

  it('names a wrong text as for articles', () => {
    expect(parseEventSave({ ...body, title: 1, details })).toBe('title')
  })
})

describe('missingForPublishing', () => {
  const missing = (title: string, content: string, over = {}) =>
    missingForPublishing(title, content, { ...details, ...over })

  it('names each missing part', () => {
    expect(missing('T', '<p>x</p>')).toEqual([])
    expect(missing(' ', '<p> </p>', { start: '', country: '' })).toEqual([
      'title',
      'text',
      'start',
      'country',
    ])
  })

  it.each([
    ['', true],
    ['<p></p><p> \n</p>', true],
    ['<p>x</p>', false],
    ['plain', false],
    ['<img src="x.jpg">', false],
    ['<ul><li> <strong> x</strong></li></ul>', false],
  ])('says whether %j is no text', (content, isMissing) => {
    expect(missing('T', content).includes('text')).toBe(isMissing)
  })

  it('needs no country for an online event', () => {
    expect(
      missing('T', '<p>x</p>', { country: '', attendance: 'online' })
    ).toEqual([])
  })
})

it.each([
  ['', 0],
  [' 12,50 ', 12.5],
  ['12.5', 12.5],
  [7, 7],
  [1e-7, 1e-7],
  [-1, null],
  [NaN, null],
  ['abc', null],
  ['-1', null],
  ['1.250,00', null],
  // A thousand, or one?
  ['1,000', null],
  ['1.250', null],
  ['0,12345', 0.12345],
])('reads the price %j as %j', (typed, price) => {
  expect(parsePrice(typed)).toBe(price)
})

it('asks for what is missing only when the event goes public', () => {
  const empty = { ...details, start: '', price: 'x' }
  expect(eventProblems('', '', empty, false)).toEqual(['price'])
  expect(eventProblems('', '', empty, true)).toEqual([
    'title',
    'text',
    'start',
    'price',
  ])
})
