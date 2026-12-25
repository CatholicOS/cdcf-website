// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}))
// Only the Home template reads stats; stub it so the module loads offline.
vi.mock('@/lib/stats', () => ({ getStats: vi.fn(async () => []) }))
// StatsBar is an async server component, which a client test root cannot
// mount (it suspends); the Home tests are about the logo bands.
vi.mock('./StatsBar', () => ({ default: () => null }))
// Other templates' sections import the locale-aware Link, which needs Next.
vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

import PageRenderer from './PageRenderer'
import { renderDom } from '@/components/testing/renderDom'
import type { WPPage, WPPost, WPTeamMember } from '@/lib/wordpress/types'
import type { EventView } from '@/lib/events/model'
import { mergeFeed } from '@/lib/blog-list'
import { SUBSTACK_URL, type SubstackPost } from '@/lib/substack'

// A client hook, which these server-rendered trees do not provide for.
vi.mock('@/components/blog/TranslationNote', () => ({
  default: ({ origin }: { origin: { path: string } }) => (
    <p data-note={origin.path} />
  ),
}))

let unmount = () => {}
afterEach(() => unmount())

/** A team member with only a name, for anchor tests. */
function member(title: string): WPTeamMember {
  return {
    title,
    content: null,
    featuredImage: null,
    teamMemberFields: {
      memberRole: null,
      memberTitle: null,
      memberLinkedinUrl: null,
      memberGithubUrl: null,
    },
  }
}

/** An About page whose three bio sections list the given members. */
function aboutPage(
  board: WPTeamMember[],
  ecclesial: WPTeamMember[],
  technical: WPTeamMember[]
): WPPage {
  return {
    title: 'About',
    content: null,
    template: { templateName: 'About' },
    aboutFields: {
      teamMembers: { nodes: board },
      ecclesialCouncil: { nodes: ecclesial },
      technicalCouncil: { nodes: technical },
      governanceColumns: null,
    },
  } as unknown as WPPage
}

describe('PageRenderer About page bio anchors', () => {
  it('gives the same name a distinct anchor in every section, each linked to its own card', async () => {
    const page = aboutPage(
      [member('Ann Lee')],
      [member('Ann Lee')],
      [member('Ann Lee'), member('Tom Ciszek')]
    )
    const r = renderDom(await PageRenderer({ page }))
    unmount = r.unmount

    const sectionIds = [
      'board-of-directors',
      'ecclesial-advisory-council',
      'technical-advisory-council',
    ]
    const cards = sectionIds.map((id) =>
      [...r.container.querySelectorAll(`section#${id} .grid > [id]`)].map(
        (card) => ({
          id: card.id,
          href: card.querySelector('h3 a')?.getAttribute('href'),
        })
      )
    )

    expect(cards).toEqual([
      [{ id: 'ann-lee', href: '#ann-lee' }],
      [{ id: 'ann-lee-2', href: '#ann-lee-2' }],
      [
        { id: 'ann-lee-3', href: '#ann-lee-3' },
        { id: 'tom-ciszek', href: '#tom-ciszek' },
      ],
    ])

    const allIds = [...r.container.querySelectorAll('[id]')].map((e) => e.id)
    expect(new Set(allIds).size).toBe(allIds.length)
  })
})

describe('PageRenderer Home sponsors and partners', () => {
  const home = {
    title: 'Home',
    content: null,
    template: { templateName: 'Home' },
  } as unknown as WPPage

  it('shows a sponsors band and a partners band, each titled, linking out when there is a URL', async () => {
    const view = await renderDom(
      await PageRenderer({
        page: home,
        sponsors: [
          {
            databaseId: 1683,
            title: 'Sophia Institute Press',
            featuredImage: null,
            sponsorFields: {
              sponsorTier: ['bronze'],
              sponsorUrl: 'https://sophiainstitute.com/',
            },
          },
          {
            databaseId: 1692,
            title: 'Council #8365',
            featuredImage: null,
            sponsorFields: { sponsorTier: ['bronze'], sponsorUrl: null },
          },
        ],
        partners: [
          {
            databaseId: 1700,
            title: 'A Partner',
            featuredImage: null,
            partnerFields: { partnerUrl: 'https://partner.example/' },
          },
        ],
      })
    )
    unmount = view.unmount
    const headings = [...view.container.querySelectorAll('h2')].map(
      (h) => h.textContent
    )
    expect(headings).toEqual(['title', 'title'])

    const links = [...view.container.querySelectorAll('a[target=_blank]')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://sophiainstitute.com/',
      'https://partner.example/',
    ])
    // With no logo to show, the name is printed; it is always the tooltip.
    expect(view.container.textContent).toContain('Council #8365')
    expect(
      view.container.querySelector('[title="Council #8365"]')
    ).not.toBeNull()
  })

  it('shows a logo in place of the name, which becomes its alt text and tooltip', async () => {
    const view = await renderDom(
      await PageRenderer({
        page: home,
        sponsors: [
          {
            databaseId: 1683,
            title: 'Sophia Institute Press',
            featuredImage: {
              node: {
                sourceUrl: 'https://cms.example/sophia.webp',
                altText: '',
                mediaDetails: { width: 467, height: 250 },
              },
            },
            sponsorFields: { sponsorTier: ['bronze'], sponsorUrl: null },
          },
        ],
      })
    )
    unmount = view.unmount
    const img = view.container.querySelector('img')
    expect(img?.getAttribute('alt')).toBe('Sophia Institute Press')
    expect(img?.getAttribute('width')).toBe('467')
    expect(img?.getAttribute('height')).toBe('250')
    expect(img?.parentElement?.getAttribute('title')).toBe(
      'Sophia Institute Press'
    )
    expect(view.container.textContent).not.toContain('Sophia Institute Press')
  })

  it('leaves out a band with nobody in it', async () => {
    const view = await renderDom(
      await PageRenderer({ page: home, sponsors: [], partners: [] })
    )
    unmount = view.unmount
    expect(view.container.querySelector('h2')).toBeNull()
  })
})

const DAY = 24 * 60 * 60 * 1000

/** An in-person event starting `days` from now (negative: in the past). */
function event(days: number): EventView {
  const start = new Date(Date.now() + days * DAY)
  const id = 1000 + days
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
  }
}

/** The first element matching `selector` whose text is exactly `text`. */
function byText(root: ParentNode, selector: string, text: string) {
  const found = [...root.querySelectorAll(selector)].find(
    (e) => e.textContent === text
  )
  if (!found) throw new Error(`no ${selector} reading "${text}"`)
  return found
}

/** Whether `a` comes before `b` in document order. */
function precedes(a: Node, b: Node) {
  return Boolean(
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
  )
}

describe('PageRenderer events', () => {
  const home = {
    title: 'Home',
    content: null,
    template: { templateName: 'Home' },
  } as unknown as WPPage

  it('renders the Home strip before the sponsor band', async () => {
    const view = renderDom(
      await PageRenderer({
        page: home,
        events: [event(5)],
        sponsors: [
          {
            databaseId: 1,
            title: 'A Sponsor',
            featuredImage: null,
            sponsorFields: { sponsorTier: ['bronze'], sponsorUrl: null },
          },
        ],
      })
    )
    unmount = view.unmount
    const strip = byText(view.container, 'h2', 'upcomingHeading')
    const sponsors = byText(view.container, 'h2', 'title')
    expect(precedes(strip, sponsors)).toBe(true)
    expect(view.container.textContent).toContain('Event 1005')
  })

  it('shows no upcoming heading on Home when every event is past', async () => {
    const view = renderDom(
      await PageRenderer({ page: home, events: [event(-5)] })
    )
    unmount = view.unmount
    expect(view.container.textContent).not.toContain('upcomingHeading')
    expect(view.container.textContent).not.toContain('Event 995')
  })

  it('renders the Blog strip above the posts', async () => {
    const view = renderDom(
      await PageRenderer({
        page: {
          title: 'Blog',
          content: null,
          template: { templateName: 'Blog' },
        } as unknown as WPPage,
        events: [event(3)],
        blogEntries: mergeFeed(
          [
            {
              title: 'A Post',
              slug: 'a-post',
              date: null,
              excerpt: null,
              featuredImage: null,
              author: null,
              tags: { nodes: [] },
            } as unknown as WPPost,
          ],
          []
        ),
      })
    )
    unmount = view.unmount
    const strip = byText(view.container, 'h2', 'upcomingHeading')
    const post = byText(view.container, 'h3', 'A Post')
    expect(precedes(strip, post)).toBe(true)
  })

  it('renders the Events page content, then upcoming and past events', async () => {
    const view = renderDom(
      await PageRenderer({
        page: {
          title: 'Events',
          content: '<p>Meet us in person.</p>',
          template: { templateName: 'Events' },
        } as unknown as WPPage,
        events: [event(-4), event(4)],
      })
    )
    unmount = view.unmount
    const intro = byText(view.container, 'p', 'Meet us in person.')
    const upcoming = byText(view.container, 'h2', 'upcomingHeading')
    const past = byText(view.container, 'h2', 'pastHeading')
    expect(precedes(intro, upcoming)).toBe(true)
    expect(precedes(upcoming, past)).toBe(true)
    expect(precedes(upcoming, byText(view.container, 'h3', 'Event 1004'))).toBe(
      true
    )
    expect(precedes(past, byText(view.container, 'h3', 'Event 996'))).toBe(true)
  })
})

describe('PageRenderer Blog with Substack', () => {
  const blog = {
    title: 'Blog',
    content: null,
    template: { templateName: 'Blog' },
    blogFields: { maxPosts: 6 },
  } as unknown as WPPage

  const wpPost = {
    title: 'A Post',
    slug: 'a-post',
    date: '2026-06-06T00:00:00',
    excerpt: null,
    featuredImage: null,
    author: null,
    tags: { nodes: [] },
  } as unknown as WPPost

  const substack: SubstackPost = {
    title: 'A Community, Not a Product',
    excerpt: 'What <b>we</b> build',
    url: `${SUBSTACK_URL}/p/a-community-not-a-product`,
    authors: [{ name: 'Stephanie Quesnelle', handle: null }],
    date: '2026-12-01T19:20:32.000Z',
    image: null,
  }

  it('lists a Substack post among the articles, newest first, linking out', async () => {
    const view = renderDom(
      await PageRenderer({
        page: blog,
        blogEntries: mergeFeed([wpPost], [substack]),
      })
    )
    unmount = view.unmount
    const card = byText(view.container, 'h3', 'A Community, Not a Product ↗')
    expect(precedes(card, byText(view.container, 'h3', 'A Post'))).toBe(true)
    expect(card.querySelector('a')?.getAttribute('href')).toBe(substack.url)
    const article = card.closest('article')
    expect(article?.textContent).toContain('substackBadge')
    expect(article?.textContent).toContain('Stephanie Quesnelle')
    // The subtitle is text from another site: shown, never parsed as HTML.
    expect(article?.textContent).toContain('What <b>we</b> build')
    expect(article?.querySelector('b')).toBeNull()
    // English is the site's own language: no language note.
    expect(article?.textContent).not.toContain('inEnglish')
  })

  it('shows only the first page of entries', async () => {
    const view = renderDom(
      await PageRenderer({
        page: { ...blog, blogFields: { maxPosts: 1 } },
        blogEntries: mergeFeed([wpPost], [substack]),
      })
    )
    unmount = view.unmount
    expect(view.container.querySelectorAll('article')).toHaveLength(1)
    expect(view.container.querySelector('a[href="/blog/page/2"]')).toBeTruthy()
    // The index covers every article, not only the ones on this page.
    expect(
      view.container.querySelector('a[href="/blog/all#2026"]')
    ).toBeTruthy()
  })

  it('has a search box', async () => {
    const view = renderDom(
      await PageRenderer({ page: blog, blogEntries: mergeFeed([wpPost], []) })
    )
    unmount = view.unmount
    expect(view.container.querySelectorAll('search form')).toHaveLength(1)
  })

  it('offers no further page when every entry is shown', async () => {
    const view = renderDom(
      await PageRenderer({
        page: { ...blog, blogFields: { maxPosts: 2 } },
        blogEntries: mergeFeed([wpPost], [substack]),
      })
    )
    unmount = view.unmount
    expect(view.container.querySelector('a[href="/blog/page/2"]')).toBeNull()
    expect(view.container.querySelector('a[href="/blog/all"]')).toBeTruthy()
  })

  it("dates a card by the UTC day, whatever the server's zone", async () => {
    vi.stubEnv('TZ', 'America/New_York')
    const view = renderDom(
      await PageRenderer({
        page: blog,
        blogEntries: mergeFeed(
          [{ ...wpPost, dateGmt: '2026-06-06T00:00:00' }],
          [{ ...substack, date: '2026-12-02T01:00:00.000Z' }]
        ),
      })
    )
    vi.unstubAllEnvs()
    unmount = view.unmount
    const dates = [...view.container.querySelectorAll('time')]
    expect(dates.map((d) => d.textContent)).toEqual([
      'Dec 2, 2026',
      'Jun 6, 2026',
    ])
  })

  it('puts the Substack chip after the date and author', async () => {
    const view = renderDom(
      await PageRenderer({
        page: blog,
        blogEntries: mergeFeed([], [substack]),
        locale: 'it',
      })
    )
    unmount = view.unmount
    const card = byText(view.container, 'h3', 'A Community, Not a Product ↗')
    const meta = card.closest('article')?.querySelector('time')?.parentElement
    const texts = Array.from(meta?.children ?? []).map((el) => el.textContent)
    // Date first, so it lines up with the WordPress cards; the chip last.
    expect(meta?.firstElementChild?.tagName).toBe('TIME')
    expect(texts.at(-1)).toBe('substackBadge')
    expect(texts.indexOf('Stephanie Quesnelle')).toBeLessThan(
      texts.indexOf('substackBadge')
    )
  })

  it('says when articles could not be loaded', async () => {
    const view = renderDom(
      await PageRenderer({
        page: blog,
        blogEntries: mergeFeed([], [substack]),
        blogUnavailable: true,
        locale: 'it',
      })
    )
    unmount = view.unmount
    const notice = view.container.querySelector('[role="status"]')
    expect(notice?.textContent).toBe('unavailable')
  })

  it('has no notice when the articles are there', async () => {
    const view = renderDom(
      await PageRenderer({ page: blog, blogEntries: mergeFeed([], [substack]) })
    )
    unmount = view.unmount
    expect(view.container.querySelector('[role="status"]')).toBeNull()
  })

  it("shows the post's Substack section, untranslated and not as a link", async () => {
    const view = renderDom(
      await PageRenderer({
        page: blog,
        blogEntries: mergeFeed(
          [],
          [{ ...substack, section: 'Essays & Analysis' }]
        ),
        locale: 'it',
      })
    )
    unmount = view.unmount
    const article = byText(
      view.container,
      'h3',
      'A Community, Not a Product ↗'
    ).closest('article')
    // At the foot of the card, not in the date line with the chip.
    const labels = Array.from(article?.querySelectorAll('li') ?? [])
    expect(labels.map((li) => li.textContent)).toEqual(['Essays & Analysis'])
    expect(labels[0].querySelector('a')).toBeNull()
    expect(article?.textContent).toContain('substackBadge')
  })

  it('shows no section tag when the post has none', async () => {
    const view = renderDom(
      await PageRenderer({
        page: blog,
        blogEntries: mergeFeed([], [{ ...substack, section: null }]),
      })
    )
    unmount = view.unmount
    const article = byText(
      view.container,
      'h3',
      'A Community, Not a Product ↗'
    ).closest('article')
    expect(article?.querySelector('li')).toBeNull()
  })

  it('marks a Substack post as English on the other languages', async () => {
    const view = renderDom(
      await PageRenderer({
        page: blog,
        blogEntries: mergeFeed([], [substack]),
        locale: 'it',
      })
    )
    unmount = view.unmount
    const card = byText(view.container, 'h3', 'A Community, Not a Product ↗')
    expect(card.closest('article')?.textContent).toContain('inEnglish')
  })

  it('invites readers to subscribe to the newsletter', async () => {
    const view = renderDom(
      await PageRenderer({ page: blog, blogEntries: mergeFeed([wpPost], []) })
    )
    unmount = view.unmount
    expect(view.container.textContent).toContain('newsletterHeading')
    const subscribe = Array.from(view.container.querySelectorAll('a')).find(
      (a) => a.textContent === 'newsletterButton'
    )
    expect(subscribe?.getAttribute('href')).toBe(`${SUBSTACK_URL}/subscribe`)
  })
})

describe('PageRenderer translation note', () => {
  const render = async (templateName: string, content: string | null) => {
    const r = renderDom(
      await PageRenderer({
        page: {
          ...aboutPage([], [], []),
          content,
          template: { templateName },
        },
        origin: { locale: 'en', path: '/original' },
      })
    )
    unmount = r.unmount
    return r.container
  }

  it.each(['Default', 'About', 'Governance TOC'])(
    'stands above the text of a %s page',
    async (template) => {
      const container = await render(template, '<p id="text">Testo</p>')
      const note = container.querySelector('[data-note="/original"]')
      const text = container.querySelector('#text')
      expect(note && text && note.compareDocumentPosition(text)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      )
    }
  )

  it('is left out where there is no text, and on other pages', async () => {
    expect(
      (await render('About', null)).querySelector('[data-note]')
    ).toBeNull()
    unmount()
    const contact = await render('Contact', '<p>Testo</p>')
    expect(contact.querySelector('[data-note]')).toBeNull()
  })
})
