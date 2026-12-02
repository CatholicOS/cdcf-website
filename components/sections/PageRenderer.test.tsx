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
import type { WPPage, WPTeamMember } from '@/lib/wordpress/types'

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
