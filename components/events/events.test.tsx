// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Server components read the real English strings, so labels such as
// "Register on Luma" are checked as visitors see them.
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const messages = (await import('@/messages/en.json')).default
  return {
    getTranslations: vi.fn(async (namespace: 'events') =>
      createTranslator({ locale: 'en', messages, namespace })
    ),
  }
})
vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href} data-internal="">
      {children}
    </a>
  ),
}))

// The strip localizes its "See all events" link from the page-path map.
const localizedPaths = vi.hoisted(() => ({
  get: vi.fn<(locale: string) => Promise<Record<string, string>>>(
    async () => ({})
  ),
}))
vi.mock('@/lib/wordpress/api', () => ({
  getLocalizedPagePaths: (locale: string) => localizedPaths.get(locale),
}))

import EventCard from './EventCard'
import EventsListing from './EventsListing'
import OrganizerList from './OrganizerList'
import PressList from './PressList'
import RegisterButton from './RegisterButton'
import StatusBadge from './StatusBadge'
import UpcomingEventsStrip from './UpcomingEventsStrip'
import { buttonByText, click, renderDom } from '@/components/testing/renderDom'
import type { EventView } from '@/lib/events/model'

let unmount = () => {}
afterEach(() => unmount())

const NOW = new Date('2026-12-02T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

/** An in-person event starting `days` from NOW (negative: in the past). */
function event(days: number, over: Partial<EventView> = {}): EventView {
  const start = new Date(NOW.getTime() + days * DAY)
  const id = over.id ?? 1000 + days
  return {
    id,
    slug: `event-${id}`,
    title: `Event ${id}`,
    excerpt: '',
    contentHtml: '',
    image: null,
    start,
    end: new Date(start.getTime() + 2 * 60 * 60 * 1000),
    timeZone: 'Europe/Rome',
    previousStart: null,
    attendance: 'in_person',
    status: 'scheduled',
    venueName: null,
    streetAddress: null,
    postalCode: null,
    city: 'Rome',
    region: null,
    country: 'IT',
    registrationUrl: 'https://example.org/register',
    price: 0,
    currency: 'USD',
    writeupHtml: null,
    highlights: null,
    series: null,
    organizers: [],
    press: [],
    ...over,
  }
}

function mount(node: ReactNode) {
  const r = renderDom(node)
  unmount = r.unmount
  return r.container
}

const titles = (root: ParentNode) =>
  [...root.querySelectorAll('h3')].map((h) => h.textContent)

describe('UpcomingEventsStrip', () => {
  it('renders nothing when every event is past', async () => {
    const out = await UpcomingEventsStrip({
      events: [event(-3), event(-10)],
      locale: 'en',
      now: NOW,
    })
    expect(out).toBeNull()
  })

  it('shows only the three soonest of five upcoming events, and links to all events', async () => {
    const events = [event(9), event(2), event(30), event(5), event(1)]
    const c = mount(
      await UpcomingEventsStrip({ events, locale: 'en', now: NOW })
    )
    expect(titles(c)).toEqual(['Event 1001', 'Event 1002', 'Event 1005'])
    const seeAll = [...c.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('See all events')
    )
    expect(seeAll?.getAttribute('href')).toBe('/events')
  })

  it("links to the events page's localized path in another language", async () => {
    localizedPaths.get.mockResolvedValueOnce({ '/events': '/eventi' })
    const c = mount(
      await UpcomingEventsStrip({ events: [event(2)], locale: 'it', now: NOW })
    )
    expect(localizedPaths.get).toHaveBeenLastCalledWith('it')
    const seeAll = [...c.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('See all events')
    )
    expect(seeAll?.getAttribute('href')).toBe('/eventi')
  })
})

describe('RegisterButton', () => {
  it('is absent on a past event', async () => {
    expect(await RegisterButton({ event: event(-1), now: NOW })).toBeNull()
  })

  it('is absent on cancelled and postponed events', async () => {
    for (const status of ['cancelled', 'postponed'] as const) {
      expect(
        await RegisterButton({ event: event(3, { status }), now: NOW })
      ).toBeNull()
    }
  })

  it('is absent without an http(s) registration URL', async () => {
    for (const registrationUrl of [null, 'javascript:alert(1)', '/register']) {
      expect(
        await RegisterButton({ event: event(3, { registrationUrl }), now: NOW })
      ).toBeNull()
    }
  })

  it('names the platform: "Register on Luma" for a lu.ma URL', async () => {
    const c = mount(
      await RegisterButton({
        event: event(3, { registrationUrl: 'https://lu.ma/cdcf-rome' }),
        now: NOW,
      })
    )
    const a = c.querySelector('a')
    expect(a?.textContent).toBe('Register on Luma')
    expect(a?.getAttribute('href')).toBe('https://lu.ma/cdcf-rome')
    expect(a?.getAttribute('target')).toBe('_blank')
  })

  it('says "Register on Eventbrite" and plain "Register" elsewhere', async () => {
    const label = async (registrationUrl: string) => {
      const c = mount(
        await RegisterButton({ event: event(3, { registrationUrl }), now: NOW })
      )
      const text = c.querySelector('a')?.textContent
      unmount()
      return text
    }
    expect(await label('https://www.eventbrite.it/e/123')).toBe(
      'Register on Eventbrite'
    )
    expect(await label('https://example.org/register')).toBe('Register')
  })
})

describe('EventCard', () => {
  const linkTexts = (root: ParentNode) =>
    [...root.querySelectorAll('a')].map((a) => a.textContent)

  it('links a past card with "Read what happened" only when it has a write-up', async () => {
    const withWriteup = mount(
      await EventCard({
        event: event(-5, { writeupHtml: '<p>60 came.</p>' }),
        locale: 'en',
        now: NOW,
      })
    )
    const link = [...withWriteup.querySelectorAll('a')].find(
      (a) => a.textContent === 'Read what happened'
    )
    expect(link?.getAttribute('href')).toBe('/events/event-995')
    expect(linkTexts(withWriteup)).not.toContain('Event details')
    unmount()

    const without = mount(
      await EventCard({ event: event(-5), locale: 'en', now: NOW })
    )
    expect(linkTexts(without)).toContain('Event details')
    expect(linkTexts(without)).not.toContain('Read what happened')
  })

  it('shows the highlights line on a past card only', async () => {
    const highlights = '60+ participants · 15+ projects'
    const past = mount(
      await EventCard({
        event: event(-5, { highlights }),
        locale: 'en',
        now: NOW,
      })
    )
    expect(past.textContent).toContain(highlights)
    unmount()

    const upcoming = mount(
      await EventCard({
        event: event(4, { highlights }),
        locale: 'en',
        now: NOW,
      })
    )
    expect(upcoming.textContent).not.toContain(highlights)
    unmount()

    const none = mount(
      await EventCard({ event: event(-5), locale: 'en', now: NOW })
    )
    expect(none.querySelector('[data-highlights]')).toBeNull()
  })

  it('links an upcoming card to its page and offers registration', async () => {
    const c = mount(
      await EventCard({ event: event(4), locale: 'en', now: NOW })
    )
    const title = c.querySelector('h3 a')
    expect(title?.getAttribute('href')).toBe('/events/event-1004')
    expect(linkTexts(c)).toContain('Register')
    expect(linkTexts(c)).not.toContain('Event details')
    expect(c.textContent).toContain('Rome')
  })

  it('shows "Online" for an online event and "Also online" for a hybrid one', async () => {
    const online = mount(
      await EventCard({
        event: event(4, { attendance: 'online', city: null }),
        locale: 'en',
        now: NOW,
      })
    )
    expect(online.textContent).toContain('Online')
    unmount()

    const hybrid = mount(
      await EventCard({
        event: event(4, { attendance: 'hybrid' }),
        locale: 'en',
        now: NOW,
      })
    )
    expect(hybrid.textContent).toContain('Rome')
    expect(hybrid.textContent).toContain('Also online')
  })
})

describe('EventsListing', () => {
  it('says there are no upcoming events when there are none', async () => {
    const c = mount(
      await EventsListing({ events: [event(-2)], locale: 'en', now: NOW })
    )
    expect(c.textContent).toContain('No upcoming events right now.')
    expect(titles(c)).toEqual(['Event 998'])
  })

  it('omits the empty upcoming section when showEmptyNotice is false', async () => {
    const c = mount(
      await EventsListing({
        events: [event(-2)],
        locale: 'en',
        now: NOW,
        showEmptyNotice: false,
      })
    )
    expect(c.textContent).not.toContain('Upcoming events')
    expect(c.textContent).not.toContain('No upcoming events right now.')
    expect(c.textContent).toContain('Past events')
    expect(titles(c)).toEqual(['Event 998'])
  })

  it('hides past events beyond 12 until "Show more past events" is clicked', async () => {
    const past = Array.from({ length: 14 }, (_, i) => event(-(i + 1)))
    const c = mount(
      await EventsListing({
        events: [event(3), ...past],
        locale: 'en',
        now: NOW,
      })
    )
    expect(c.textContent).not.toContain('No upcoming events right now.')
    // One upcoming card, then the 12 most recent past ones.
    expect(titles(c)).toHaveLength(13)
    expect(titles(c)).not.toContain('Event 987')
    expect(titles(c)).not.toContain('Event 986')

    click(buttonByText(c, 'Show more past events'))
    expect(titles(c)).toHaveLength(15)
    expect(titles(c).at(-1)).toBe('Event 986')
    expect(buttonByText(c, 'Show more past events')).toBeUndefined()
  })

  it('has no "show more" button with 12 or fewer past events', async () => {
    const c = mount(
      await EventsListing({
        events: Array.from({ length: 12 }, (_, i) => event(-(i + 1))),
        locale: 'en',
        now: NOW,
      })
    )
    expect(titles(c)).toHaveLength(12)
    expect(buttonByText(c, 'Show more past events')).toBeUndefined()
  })
})

describe('PressList', () => {
  it('lists newest first with hreflang, the language name and the date', async () => {
    const c = mount(
      await PressList({
        locale: 'en',
        items: [
          {
            id: 1,
            headline: 'Older story',
            outlet: 'Avvenire',
            url: 'https://avvenire.it/a',
            language: 'it',
            date: '2026-10-01',
          },
          {
            id: 2,
            headline: 'Newer story',
            outlet: 'Aleteia',
            url: 'https://aleteia.org/b',
            language: 'es',
            date: '2026-11-20',
          },
        ],
      })
    )
    const links = [...c.querySelectorAll('li a')]
    expect(links.map((a) => a.textContent)).toEqual([
      'Newer story',
      'Older story',
    ])
    expect(links[0].getAttribute('hreflang')).toBe('es')
    expect(links[0].getAttribute('rel')).toBe('noopener')
    expect(links[0].getAttribute('target')).toBe('_blank')
    const items = [...c.querySelectorAll('li')].map((li) => li.textContent)
    expect(items[0]).toContain('Aleteia')
    expect(items[0]).toContain('Spanish')
    expect(items[0]).toContain('Nov 20, 2026')
    expect(items[1]).toContain('Italian')
  })

  it('renders nothing without items', async () => {
    expect(await PressList({ items: [], locale: 'en' })).toBeNull()
  })

  it('drops items whose URL is not http(s)', async () => {
    const item = (id: number, url: string) => ({
      id,
      headline: `Story ${id}`,
      outlet: '',
      url,
      language: 'en',
      date: '2026-11-01',
    })
    const c = mount(
      await PressList({
        locale: 'en',
        items: [
          item(1, 'javascript:alert(1)'),
          item(2, 'https://example.org/ok'),
          item(3, '/relative'),
        ],
      })
    )
    expect([...c.querySelectorAll('li a')].map((a) => a.textContent)).toEqual([
      'Story 2',
    ])
    unmount()

    expect(
      await PressList({ locale: 'en', items: [item(4, 'ftp://x.org/a')] })
    ).toBeNull()
  })
})

describe('OrganizerList', () => {
  it('links an academic organizer internally and a partner externally', () => {
    const c = mount(
      <OrganizerList
        organizers={[
          {
            kind: 'academic',
            name: 'Theology, University of Notre Dame',
            slug: 'notre-dame',
            websiteUrl: 'https://nd.edu',
          },
          {
            kind: 'partner',
            name: 'Partner Org',
            url: 'https://partner.example',
            logo: {
              sourceUrl: 'https://cms.example/logo.png',
              altText: '',
              mediaDetails: { width: 200, height: 100 },
            },
          },
        ]}
      />
    )
    const [academic, partner] = [...c.querySelectorAll('li a')]
    expect(academic.getAttribute('href')).toBe(
      '/academic-collaborations/notre-dame'
    )
    expect(academic.hasAttribute('data-internal')).toBe(true)
    expect(academic.textContent).toBe('Theology, University of Notre Dame')

    expect(partner.getAttribute('href')).toBe('https://partner.example')
    expect(partner.getAttribute('rel')).toBe('noopener')
    expect(partner.getAttribute('target')).toBe('_blank')
    expect(partner.querySelector('img')?.getAttribute('alt')).toBe(
      'Partner Org'
    )
  })
})

describe('StatusBadge', () => {
  const badge = async (over: Partial<EventView>) => {
    const out = await StatusBadge({ event: event(3, over), locale: 'en' })
    if (!out) return null
    const text = mount(out).textContent
    unmount()
    return text
  }

  it('shows nothing for a scheduled event', async () => {
    expect(await badge({})).toBeNull()
  })

  it('marks cancelled and postponed events', async () => {
    expect(await badge({ status: 'cancelled' })).toBe('Cancelled')
    expect(await badge({ status: 'postponed' })).toBe('Postponed')
  })

  it('gives a rescheduled event its original date, in the event time zone', async () => {
    // 23:30 UTC on 14 Oct is already 15 Oct in Rome.
    expect(
      await badge({
        status: 'rescheduled',
        previousStart: new Date('2026-10-14T23:30:00Z'),
      })
    ).toBe('Rescheduled — originally October 15, 2026')
  })

  it('says just "Rescheduled" when the original date is unknown', async () => {
    expect(await badge({ status: 'rescheduled', previousStart: null })).toBe(
      'Rescheduled'
    )
  })

  it('appears on the event card', async () => {
    const c = mount(
      await EventCard({
        event: event(3, { status: 'cancelled' }),
        locale: 'en',
        now: NOW,
      })
    )
    expect(c.textContent).toContain('Cancelled')
    expect(
      [...c.querySelectorAll('a')].map((a) => a.textContent)
    ).not.toContain('Register')
  })
})
