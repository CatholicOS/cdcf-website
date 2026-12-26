// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import {
  buttonByText,
  click,
  renderDom,
  typeInto,
} from '@/components/testing/renderDom'
import { readArticleBackup, writeArticleBackup } from '@/lib/article-backup'
import type { EventDetails, EventOptions, MyEventFull } from '@/lib/my-events'

const reviewFetch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/review-client', async (original) => ({
  ...(await original<typeof import('@/lib/review-client')>()),
  reviewFetch,
}))
const replace = vi.hoisted(() => vi.fn())
vi.mock('@/src/i18n/navigation', () => ({ useRouter: () => ({ replace }) }))

import { EventGate } from './EventGate'

const none: EventDetails = {
  start: '',
  end: '',
  timezone: 'Europe/Rome',
  attendance: 'in_person',
  venue_name: '',
  street_address: '',
  postal_code: '',
  city: '',
  region: '',
  country: '',
  registration_url: '',
  price: 0,
  currency: 'EUR',
  series: 0,
  organizers: [],
  status: 'scheduled',
  previous_start: '',
  press: [],
  highlights: '',
  writeup: '',
}
const full: EventDetails = {
  ...none,
  start: '2099-05-03 18:30:00',
  venue_name: 'Sala',
  city: 'Roma',
  country: 'IT',
}
const event: MyEventFull = {
  id: 5,
  title: 'Hackathon',
  status: 'draft',
  lang: 'it',
  modified: '2026-12-24T10:00:00+00:00',
  publish_at: '',
  link: '',
  substack: false,
  editable: true,
  web_edited: true,
  edit_url: '',
  content: '<p>Text</p>',
  excerpt: '',
  cover: null,
  version: 'v1',
  author: 7,
  author_name: 'A',
  translate: false,
  deletable: true,
  can: { publish: true, upload: true },
  details: full,
  linked: [],
  writeup_web_edited: true,
  begun: true,
  public: false,
  locked: false,
}
const blank = { title: '', content: '', details: none, begun: false }
const options: EventOptions = {
  series: [{ id: 70, title: 'Hackathons' }],
  organizers: [
    { id: 72, title: 'Partner' },
    { id: 73, title: 'University' },
  ],
  press: [{ id: 74, title: 'In the news' }],
  timezones: [
    { id: 'Europe/Rome', title: 'Europe/Rome (Italy)' },
    { id: 'America/New_York', title: 'America/New_York (United States)' },
  ],
  countries: ['US', 'IT', 'DE'],
  currencies: ['EUR', 'USD'],
}
const answer = (change: Partial<MyEventFull> = {}) => ({
  ok: true,
  data: {
    ...event,
    version: 'v2',
    ...change,
    queued: [],
    translation_failed: false,
    requeued: false,
  },
})
const sent = (call = 0) => JSON.parse(reviewFetch.mock.calls[call][1].body)
const settle = () => act(async () => {})

let view: ReturnType<typeof renderDom>
const mount = async (
  change: Partial<MyEventFull> = {},
  offered: Partial<EventOptions> = {}
) => {
  view = renderDom(
    <EventGate
      initial={{ ...event, ...change }}
      options={{ ...options, ...offered }}
    />
  )
  await settle()
  return view.container
}
const press = async (root: HTMLElement, text: string) => {
  click(buttonByText(root, text))
  await settle()
}
type Input = HTMLInputElement & HTMLSelectElement
/** The field with this label. */
const field = (root: HTMLElement, label: string) => {
  const found = [...root.querySelectorAll('label')].find(
    (l) => l.textContent?.trim() === label
  )
  return (found?.htmlFor
    ? root.querySelector(`[id="${found.htmlFor}"]`)
    : (found?.querySelector('input') ?? null)) as unknown as Input | null
}
const problem = (root: HTMLElement, label: string) => {
  const it = field(root, label)
  if (it?.getAttribute('aria-invalid') !== 'true') return null
  const ids = it.getAttribute('aria-describedby')?.split(' ') ?? []
  return ids
    .map((id) => root.querySelector(`[id="${id}"]`)?.textContent)
    .join(' ')
}
const radio = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll('label')]
    .find((l) => l.textContent?.includes(text))
    ?.querySelector('input') ?? null
const pick = (select: Input | null, value: string) =>
  act(async () => {
    if (!select) throw new Error('no such field')
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
const zoneIs = (timeZone: string) =>
  vi
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions)

beforeEach(() => {
  reviewFetch.mockReset()
  replace.mockReset()
  localStorage.clear()
})
afterEach(() => {
  view.unmount()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('EventEditor', () => {
  it('starts a new event in the browser’s time zone when it is offered', async () => {
    zoneIs('America/New_York')
    let root = await mount(blank)
    expect(field(root, 'Time zone')?.value).toBe('America/New_York')
    expect(buttonByText(root, 'Save draft')?.disabled).toBe(true)
    view.unmount()

    zoneIs('Asia/Tokyo')
    root = await mount(blank)
    expect(field(root, 'Time zone')?.value).toBe('Europe/Rome')
    view.unmount()

    zoneIs('America/New_York')
    root = await mount({ ...blank, begun: true })
    expect(field(root, 'Time zone')?.value).toBe('Europe/Rome')
  })

  it('sends times as at the venue, and an emptied end as none', async () => {
    const root = await mount({
      details: { ...full, end: '2099-05-04 12:00:00' },
    })
    expect(field(root, 'Start')?.value).toBe('2099-05-03T18:30')
    reviewFetch.mockResolvedValue(answer())
    typeInto(field(root, 'Start'), '2099-05-02T09:05')
    typeInto(field(root, 'End'), '')
    await press(root, 'Save draft')
    expect(reviewFetch.mock.calls[0][0]).toBe('/api/my-events/5')
    expect(sent()).toMatchObject({ version: 'v1', title: 'Hackathon' })
    expect(sent().details).toEqual({
      ...full,
      start: '2099-05-02 09:05:00',
      end: '',
    })
  })

  it('hides the place of an online event, and keeps it until saved', async () => {
    const root = await mount()
    click(field(root, 'Online'))
    expect(field(root, 'Venue')).toBeNull()
    expect(field(root, 'Country')).toBeNull()
    click(field(root, 'In person'))
    expect(field(root, 'Venue')?.value).toBe('Sala')

    click(field(root, 'Online'))
    reviewFetch.mockResolvedValue(
      answer({ details: { ...none, attendance: 'online' } })
    )
    await press(root, 'Save draft')
    click(field(root, 'In person'))
    expect(field(root, 'Venue')?.value).toBe('')
  })

  it('takes what a save changed, though something was typed meanwhile', async () => {
    const root = await mount()
    click(field(root, 'Online'))
    let finish: (value: unknown) => void = () => {}
    reviewFetch.mockReturnValue(new Promise((r) => (finish = r)))
    await press(root, 'Save draft')
    typeInto(field(root, 'Price'), '7')
    await act(async () =>
      finish(answer({ details: { ...none, attendance: 'online' } }))
    )
    reviewFetch.mockResolvedValue(answer())
    await press(root, 'Save draft')
    expect(sent(1).details).toMatchObject({
      price: 7,
      attendance: 'online',
      venue_name: '',
      country: '',
    })
  })

  it('names the countries, in order', async () => {
    const root = await mount()
    const names = [...(field(root, 'Country')?.options ?? [])].map(
      (o) => o.text
    )
    expect(names).toEqual(['Choose…', 'Germany', 'Italy', 'United States'])
  })

  it('reads a price with a comma, and refuses what is no price', async () => {
    const root = await mount()
    typeInto(field(root, 'Price'), 'abc')
    await press(root, 'Save draft')
    expect(reviewFetch).not.toHaveBeenCalled()
    expect(problem(root, 'Price')).toContain('as a number')

    reviewFetch.mockResolvedValue(answer())
    typeInto(field(root, 'Price'), '12,50')
    expect(problem(root, 'Price')).toBeNull()
    await press(root, 'Save draft')
    expect(sent().details.price).toBe(12.5)
  })

  it('refuses an end before the start and a link that is none', async () => {
    const root = await mount()
    typeInto(field(root, 'End'), '2099-05-03T18:00')
    typeInto(field(root, 'Registration link'), 'example.org')
    await press(root, 'Save draft')
    expect(problem(root, 'End')).toContain('before the start')
    expect(problem(root, 'Registration link')).toContain('https://')
    expect(reviewFetch).not.toHaveBeenCalled()
  })

  it('marks what is missing instead of publishing', async () => {
    const root = await mount(blank)
    await press(root, 'Publish…')
    expect(buttonByText(root, 'Publish now')).toBeUndefined()
    expect(problem(root, 'Title')).toContain('title')
    expect(problem(root, 'Start')).toContain('starts')
    expect(problem(root, 'Country')).toContain('country')
    expect(root.textContent).toContain('Describe the event.')
    const text = root.querySelector('.ProseMirror')
    expect(text?.getAttribute('aria-invalid')).toBe('true')
    const why = text?.getAttribute('aria-describedby')
    expect(root.querySelector(`[id="${why}"]`)?.textContent).toContain(
      'Describe the event.'
    )
    click(field(root, 'Online'))
    expect(root.textContent).not.toContain('Choose a country')
    // A draft may still be saved.
    reviewFetch.mockResolvedValue(answer(blank))
    await press(root, 'Save draft')
    expect(reviewFetch).toHaveBeenCalledTimes(1)
    expect(text?.hasAttribute('aria-invalid')).toBe(false)
    expect(text?.hasAttribute('aria-describedby')).toBe(false)
  })

  it('previews only with a start, and says why', async () => {
    const root = await mount({ details: none })
    const button = buttonByText(root, 'Preview')
    expect(button?.disabled).toBe(true)
    const why = button?.getAttribute('aria-describedby')
    expect(root.querySelector(`[id="${why}"]`)?.textContent).toContain('start')
    typeInto(field(root, 'Start'), '2099-05-02T09:05')
    expect(buttonByText(root, 'Preview')?.disabled).toBe(false)
  })

  it('lets a past event be published, after a reminder', async () => {
    const root = await mount({
      details: { ...full, start: '2020-05-03 18:30:00' },
    })
    await press(root, 'Publish…')
    expect(root.textContent).toContain('in the past')
    reviewFetch.mockResolvedValue(answer({ status: 'publish' }))
    await press(root, 'Publish now')
    expect(sent()).toMatchObject({ action: 'publish', translate: true })
  })

  it('offers the series and organizers, with those it already has', async () => {
    let root = await mount({
      details: { ...full, series: 71, organizers: [74] },
      linked: [
        { id: 71, title: 'Old series' },
        { id: 74, title: 'Old partner' },
      ],
    })
    expect(field(root, 'Series')?.selectedOptions[0].text).toBe('Old series')
    expect(field(root, 'Old partner')?.checked).toBe(true)
    click(field(root, 'University'))
    reviewFetch.mockResolvedValue(answer())
    await press(root, 'Save draft')
    expect(sent().details).toMatchObject({ series: 71, organizers: [74, 73] })
    view.unmount()

    root = await mount({}, { series: [], organizers: [] })
    expect(root.textContent).not.toContain('co-organizers')
  })

  it('lets a restored choice that is no longer offered be taken off', async () => {
    const root = await mount()
    click(field(root, 'Partner'))
    view.unmount()
    const again = await mount({}, { organizers: [] })
    expect(field(again, '#72')?.checked).toBe(true)
    click(field(again, '#72'))
    reviewFetch.mockResolvedValue(answer())
    await press(again, 'Save draft')
    expect(sent().details.organizers).toEqual([])
  })

  describe('unsaved changes', () => {
    it('come back with the date, place and price', async () => {
      const root = await mount()
      typeInto(field(root, 'Start'), '2099-06-01T10:00')
      typeInto(field(root, 'City'), 'Milano')
      typeInto(field(root, 'Price'), '12,50')
      view.unmount()
      const again = await mount()
      expect(again.textContent).toContain('were restored')
      expect(field(again, 'Start')?.value).toBe('2099-06-01T10:00')
      expect(field(again, 'City')?.value).toBe('Milano')
      expect(field(again, 'Price')?.value).toBe('12,50')

      await press(again, 'Discard the unsaved changes')
      expect(field(again, 'City')?.value).toBe('Roma')
    })

    it('are offered when the event was saved since', async () => {
      typeInto(field(await mount(), 'City'), 'Milano')
      view.unmount()
      const root = await mount({ version: 'v9' })
      expect(root.textContent).toContain('the event has been saved since')
      expect(field(root, 'City')?.value).toBe('Roma')
      await press(root, 'Use the unsaved changes')
      expect(field(root, 'City')?.value).toBe('Milano')
    })
  })

  describe('translating a published event again', () => {
    const published = {
      status: 'publish' as const,
      public: true,
      deletable: false,
    }
    const again = (root: HTMLElement) =>
      root.querySelector<HTMLInputElement>('label [type=checkbox][data-again]')

    it('is ticked when a text changes, not for the date', async () => {
      const root = await mount(published)
      click(field(root, 'In the news'))
      await pick(field(root, 'Status'), 'postponed')
      expect(again(root)?.checked).toBe(false)
      typeInto(field(root, 'City'), 'Milano')
      expect(again(root)?.checked).toBe(true)
      reviewFetch.mockResolvedValue(
        answer({ ...published, details: { ...full, city: 'Milano' } })
      )
      await press(root, 'Save changes')
      expect(sent().translate).toBe(true)
      expect(again(root)?.checked).toBe(false)
    })

    it('stays unticked once the author unticked it', async () => {
      const root = await mount(published)
      typeInto(field(root, 'Title'), 'Hackathon 2')
      click(again(root))
      expect(again(root)?.checked).toBe(false)
      typeInto(field(root, 'Title'), 'Hackathon 3')
      expect(again(root)?.checked).toBe(false)
    })
  })
})

describe('changing a published event', () => {
  const published = {
    status: 'publish' as const,
    public: true,
    deletable: false,
  }
  const asks = (root: HTMLElement) =>
    root.textContent?.includes('Why does the start change?')

  it('is offered for a published event only', async () => {
    let root = await mount()
    expect(root.textContent).not.toContain('Changes and follow-up')
    view.unmount()
    root = await mount({
      status: 'future',
      publish_at: '2099-01-01T10:00:00+00:00',
    })
    expect(root.textContent).not.toContain('Changes and follow-up')
    view.unmount()
    root = await mount(published)
    expect(root.textContent).toContain('Changes and follow-up')
    expect(field(root, 'Status')?.value).toBe('scheduled')
  })

  it('asks why the start changes before it is saved', async () => {
    const root = await mount(published)
    expect(asks(root)).toBe(false)
    typeInto(field(root, 'Start'), '2099-06-01T10:00')
    expect(asks(root)).toBe(true)
    await press(root, 'Save changes')
    expect(reviewFetch).not.toHaveBeenCalled()
    expect(root.textContent).toContain('Say whether')

    typeInto(field(root, 'Start'), '2099-05-03T18:30')
    expect(asks(root)).toBe(false)

    typeInto(field(root, 'Start'), '2099-06-01T10:00')
    click(radio(root, 'moved'))
    reviewFetch.mockResolvedValue(
      answer({
        ...published,
        details: {
          ...full,
          start: '2099-06-01 10:00:00',
          status: 'rescheduled',
          previous_start: full.start,
        },
      })
    )
    await press(root, 'Save changes')
    expect(sent()).toMatchObject({
      change: 'rescheduled',
      translate: false,
      details: { start: '2099-06-01 10:00:00' },
    })
    expect(asks(root)).toBe(false)
    expect(field(root, 'Status')?.value).toBe('rescheduled')

    // The next change is another question.
    typeInto(field(root, 'Start'), '2099-07-01T10:00')
    await press(root, 'Save changes')
    expect(reviewFetch).toHaveBeenCalledTimes(1)
    click(radio(root, 'wrong'))
    await press(root, 'Save changes')
    expect(sent(1).change).toBe('correction')
  })

  it('stays moved when something was typed during the save', async () => {
    const root = await mount(published)
    typeInto(field(root, 'Start'), '2099-06-01T10:00')
    click(radio(root, 'moved'))
    let finish: (value: unknown) => void = () => {}
    reviewFetch.mockReturnValue(new Promise((r) => (finish = r)))
    await press(root, 'Save changes')
    typeInto(field(root, 'Venue'), 'Teatro')
    const moved = {
      ...full,
      start: '2099-06-01 10:00:00',
      status: 'rescheduled',
      previous_start: full.start,
    } as const
    await act(async () => finish(answer({ ...published, details: moved })))
    reviewFetch.mockResolvedValue(answer(published))
    await press(root, 'Save changes')
    expect(sent(1).details).toEqual({ ...moved, venue_name: 'Teatro' })
  })

  it('asks for a draft that is public in another language', async () => {
    const root = await mount({ public: true, deletable: false })
    expect(root.textContent).toContain('Changes and follow-up')
    typeInto(field(root, 'Start'), '2099-06-01T10:00')
    await press(root, 'Save draft')
    expect(root.textContent).toContain('Say whether')
    expect(reviewFetch).not.toHaveBeenCalled()
  })

  it('does not ask for a draft', async () => {
    const root = await mount()
    typeInto(field(root, 'Start'), '2099-06-01T10:00')
    expect(asks(root)).toBe(false)
  })

  it('offers "rescheduled" only when there is an earlier date', async () => {
    const values = (root: HTMLElement) =>
      [...(field(root, 'Status')?.options ?? [])].map((o) => o.value)
    let root = await mount(published)
    expect(values(root)).toEqual(['scheduled', 'postponed', 'cancelled'])
    view.unmount()
    root = await mount({
      ...published,
      details: {
        ...full,
        status: 'cancelled',
        previous_start: '2099-05-01 10:00:00',
      },
    })
    expect(values(root)).toContain('rescheduled')
  })

  it('confirms before an event is cancelled', async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    const root = await mount(published)
    await pick(field(root, 'Status'), 'cancelled')
    await press(root, 'Save changes')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(reviewFetch).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    const details = { ...full, status: 'cancelled' as const }
    reviewFetch.mockResolvedValue(answer({ ...published, details }))
    await press(root, 'Save changes')
    expect(sent()).toMatchObject({ details, translate: false })

    typeInto(field(root, 'Postal code'), '00100')
    await press(root, 'Save changes')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(reviewFetch).toHaveBeenCalledTimes(2)
  })

  it('confirms once when a cancelled event is published again', async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    const root = await mount({ public: true, deletable: false })
    await pick(field(root, 'Status'), 'cancelled')
    await press(root, 'Publish…')
    expect(confirm).not.toHaveBeenCalled()
    await press(root, 'Publish now')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(reviewFetch).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    reviewFetch.mockResolvedValue(answer(published))
    await press(root, 'Publish now')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(reviewFetch).toHaveBeenCalledTimes(1)
  })

  it('sends the write-up, highlights and press, and translates the texts', async () => {
    const root = await mount({
      ...published,
      details: { ...full, writeup: '<p>It went well.</p>', press: [75] },
      linked: [{ id: 75, title: 'Old news' }],
    })
    expect(root.textContent).toContain('It went well.')
    click(field(root, 'In the news'))
    typeInto(field(root, 'Highlights'), '60+ participants')
    reviewFetch.mockResolvedValue(answer(published))
    await press(root, 'Save changes')
    expect(sent()).toMatchObject({
      translate: true,
      details: {
        press: [75, 74],
        highlights: '60+ participants',
        writeup: '<p>It went well.</p>',
      },
    })
  })

  it('keeps an unsaved write-up in the browser', async () => {
    const details = { ...full, writeup: '<p>Kept.</p>', highlights: '70+' }
    writeArticleBackup(event, {
      version: 'v1',
      title: event.title,
      content: event.content,
      excerpt: '',
      cover: null,
      details,
      at: 1,
    })
    const root = await mount(published)
    expect(root.textContent).toContain('were restored')
    expect(root.textContent).toContain('Kept.')
    expect(
      root.querySelector<HTMLInputElement>('label [data-again]')?.checked
    ).toBe(true)
    typeInto(field(root, 'City'), 'Milano')
    view.unmount()
    expect(readArticleBackup(event)?.details).toMatchObject({
      city: 'Milano',
      highlights: '70+',
      writeup: '<p>Kept.</p>',
    })
    const again = await mount(published)
    await press(again, 'Discard the unsaved changes')
    expect(again.textContent).not.toContain('Kept.')
  })
})

describe('EventGate', () => {
  it('shows a notice when the editor would lose some of the write-up', async () => {
    const writeup = '<table><tbody><tr><td>1</td></tr></tbody></table>'
    let root = await mount({
      details: { ...full, writeup },
      writeup_web_edited: false,
    })
    expect(root.querySelector('input')).toBeNull()
    expect(root.textContent).toContain('cannot keep')
    view.unmount()

    root = await mount({
      details: { ...full, writeup: '<p>Plain.</p>\n' },
      writeup_web_edited: false,
    })
    expect(root.querySelector('input')).not.toBeNull()
  })

  it('shows a notice instead of the form when it cannot be edited here', async () => {
    let root = await mount({ locked: true, link: 'https://example.org/e' })
    expect(root.querySelector('input')).toBeNull()
    expect(root.textContent).toContain('belongs to someone else')
    expect(root.querySelector('a[href="https://example.org/e"]')).not.toBeNull()
    view.unmount()

    root = await mount({
      content: '<table><tbody><tr><td>1</td></tr></tbody></table>',
      edit_url: 'https://cms.example.org/edit',
      web_edited: false,
    })
    expect(root.querySelector('input')).toBeNull()
    expect(root.textContent).toContain('cannot keep')
    expect(
      root.querySelector('a[href="https://cms.example.org/edit"]')
    ).not.toBeNull()
  })
})
