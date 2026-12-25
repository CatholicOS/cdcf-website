import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import type {
  TranslationOrigin,
  WPPage,
  WPProject,
  WPPartner,
  WPSponsor,
} from '@/lib/wordpress/types'
import type { DonatableProject, WPChildPage } from '@/lib/wordpress/api'
import type { EventView } from '@/lib/events/model'
import { getStats } from '@/lib/stats'
import HeroBanner from './HeroBanner'
import StatsBar from './StatsBar'
import ProjectGrid from './ProjectGrid'
import BlogFeed from './BlogFeed'
import NewsletterSignup from './NewsletterSignup'
import ArticlesUnavailable from '@/components/blog/ArticlesUnavailable'
import TranslationNote from '@/components/blog/TranslationNote'
import BlogNav from '@/components/blog/BlogNav'
import SearchBox from '@/components/blog/SearchBox'
import {
  blogPageSize,
  groupByMonth,
  paginate,
  type FeedEntry,
} from '@/lib/blog-list'
import LogoGrid from './LogoGrid'
import CommunitySection from './CommunitySection'
import LocalGroupsSection from './LocalGroupsSection'
import AcademicCollaborationsSection from './AcademicCollaborationsSection'
import GovernanceSection from './GovernanceSection'
import { allocateMemberAnchors } from '@/lib/member-anchors'
import CommunityProjectsSection from './CommunityProjectsSection'
import CallToAction from './CallToAction'
import TextSection from './TextSection'
import GovernanceTOC from './GovernanceTOC'
import DonationSection from './DonationSection'
import UpcomingEventsStrip from '@/components/events/UpcomingEventsStrip'
import EventsListing from '@/components/events/EventsListing'

interface PageRendererProps {
  page: WPPage
  projects?: WPProject[]
  sponsors?: WPSponsor[]
  /** Organizations that support the mission other than by donating. */
  partners?: WPPartner[]
  isLogoSymbolism?: boolean
  fishExplanationHtml?: string
  childPages?: WPChildPage[]
  parentPath?: string
  /** Projects offered in the Donate page's designation picker. */
  donatableProjects?: DonatableProject[]
  /** next-intl locale, passed to the donation form for Checkout's language. */
  locale?: string
  /** Events in this language, for the Home and Blog strips and the Events page. */
  events?: EventView[]
  /** Every article the blog lists (`getBlogEntries`); the Blog shows page 1. */
  blogEntries?: FeedEntry[]
  /** WordPress could not be read, so `blogEntries` lacks its articles. */
  blogUnavailable?: boolean
  /** The page's original, when the text shown is an unreviewed AI translation. */
  origin?: TranslationOrigin | null
}

/** Pages that are mainly a text, which say when it was translated automatically. */
export const TEXT_TEMPLATES = ['Default', 'About', 'Governance TOC']

export default async function PageRenderer({
  page,
  projects = [],
  sponsors = [],
  partners = [],
  isLogoSymbolism,
  fishExplanationHtml,
  childPages = [],
  parentPath = '/',
  donatableProjects = [],
  locale = 'en',
  events = [],
  blogEntries = [],
  blogUnavailable = false,
  origin = null,
}: PageRendererProps) {
  const template = page.template?.templateName || 'Default'
  const t = await getTranslations('about')
  const note = origin && <TranslationNote origin={origin} />

  return (
    <>
      {/* Hero — shared across all templates (only if meaningful content exists) */}
      {page.hero &&
        (page.hero.heroTagline ||
          page.hero.heroSubtitle ||
          page.hero.heroPrimaryBtnLabel ||
          page.hero.heroSecondaryBtnLabel) && (
          <HeroBanner hero={page.hero} compact={template === 'Donate'} />
        )}

      {/* Template-specific sections */}
      {template === 'Home' &&
        (await renderHome(page, sponsors, partners, events, locale))}
      {template === 'About' && renderAbout(page, t, note)}
      {template === 'Projects' &&
        renderProjects(page, projects, await getTranslations('projects'))}
      {template === 'Community' &&
        renderCommunity(page, await getTranslations('community'))}
      {template === 'Blog' &&
        (await renderBlog(page, blogEntries, blogUnavailable, events, locale))}
      {template === 'Events' && (await renderEvents(page, events, locale))}
      {template === 'Contact' && renderContact(page)}
      {template === 'Donate' && (
        <DonationSection
          page={page}
          locale={locale}
          projects={donatableProjects}
        />
      )}
      {template === 'Governance TOC' &&
        renderGovernanceTOC(page, childPages, parentPath, note)}
      {template === 'Default' &&
        renderDefault(page, note, isLogoSymbolism, fishExplanationHtml)}

      {/* CTA — shared across templates that use it */}
      {page.cta?.ctaHeading && <CallToAction cta={page.cta} />}
    </>
  )
}

async function renderHome(
  _page: WPPage,
  sponsors: WPSponsor[],
  partners: WPPartner[],
  events: EventView[],
  locale: string
) {
  const [stats, tSponsors, tPartners, strip] = await Promise.all([
    getStats(),
    getTranslations('sponsors'),
    getTranslations('partners'),
    UpcomingEventsStrip({ events, locale }),
  ])
  return (
    <>
      {strip}

      <StatsBar stats={stats} />

      {sponsors.length > 0 && (
        <LogoGrid
          items={sponsors.map((sponsor) => ({
            id: sponsor.databaseId,
            title: sponsor.title,
            image: sponsor.featuredImage?.node ?? null,
            url: sponsor.sponsorFields?.sponsorUrl ?? null,
          }))}
          title={tSponsors('title')}
          description={tSponsors('description')}
        />
      )}

      {partners.length > 0 && (
        <LogoGrid
          items={partners.map((partner) => ({
            id: partner.databaseId,
            title: partner.title,
            image: partner.featuredImage?.node ?? null,
            url: partner.partnerFields?.partnerUrl ?? null,
          }))}
          title={tPartners('title')}
          description={tPartners('description')}
          className="bg-white"
        />
      )}
    </>
  )
}

/** About page body: intro text, then the Board and both advisory councils. */
function renderAbout(
  page: WPPage,
  t: (key: string) => string,
  note: ReactNode
) {
  const about = page.aboutFields
  // One registry for the page's three bio sections, filled in render order,
  // so a person on both the Board and a council gets two distinct anchors.
  const usedAnchors = new Set<string>()
  const boardAnchors = allocateMemberAnchors(
    about?.teamMembers?.nodes ?? [],
    usedAnchors
  )
  const ecclesialAnchors = allocateMemberAnchors(
    about?.ecclesialCouncil?.nodes ?? [],
    usedAnchors
  )
  const technicalAnchors = allocateMemberAnchors(
    about?.technicalCouncil?.nodes ?? [],
    usedAnchors
  )
  return (
    <>
      {page.content && (
        <TextSection heading="" body={page.content} note={note} />
      )}

      {about?.teamMembers?.nodes && about.teamMembers.nodes.length > 0 && (
        <GovernanceSection
          id="board-of-directors"
          title={t('boardOfDirectors')}
          members={about.teamMembers.nodes}
          anchors={boardAnchors}
          columns={Number(about.governanceColumns?.[0]) || 3}
        />
      )}

      {about?.ecclesialCouncil?.nodes &&
        about.ecclesialCouncil.nodes.length > 0 && (
          <GovernanceSection
            id="ecclesial-advisory-council"
            title={t('ecclesialAdvisoryCouncil')}
            members={about.ecclesialCouncil.nodes}
            anchors={ecclesialAnchors}
            columns={Number(about.governanceColumns?.[0]) || 3}
          />
        )}

      {about?.technicalCouncil?.nodes &&
        about.technicalCouncil.nodes.length > 0 && (
          <GovernanceSection
            id="technical-advisory-council"
            title={t('technicalAdvisoryCouncil')}
            members={about.technicalCouncil.nodes}
            anchors={technicalAnchors}
            columns={Number(about.governanceColumns?.[0]) || 3}
          />
        )}
    </>
  )
}

function renderProjects(
  page: WPPage,
  projects: WPProject[],
  t: (key: string) => string
) {
  const settings = page.projectsPageFields
  const communityProjects = settings?.communityProjects?.nodes ?? []
  return (
    <>
      <ProjectGrid
        id="cdcf-projects"
        projects={projects}
        columns={Number(settings?.gridColumns?.[0]) || 3}
        submitButtonLabel={t('submitButton')}
      />
      <CommunityProjectsSection
        id="community-projects"
        projects={communityProjects}
        heading={t('communityProjectsHeading')}
        intro={t('communityProjectsIntro')}
        columns={Number(settings?.gridColumns?.[0]) || 3}
        referButtonLabel={t('referButton')}
      />
    </>
  )
}

function renderCommunity(page: WPPage, t: (key: string) => string) {
  const community = page.communityFields
  const academicCollaborations = community?.academicCollaborations?.nodes ?? []
  return (
    <>
      {community?.channels?.nodes && community.channels.nodes.length > 0 && (
        <CommunitySection
          id="online-communities"
          channels={community.channels.nodes}
          heading={t('onlineHeading')}
          intro={t('onlineIntro')}
        />
      )}

      {community?.localGroups?.nodes &&
        community.localGroups.nodes.length > 0 && (
          <LocalGroupsSection
            id="local-groups"
            groups={community.localGroups.nodes}
            heading={t('localGroupsHeading')}
            intro={t('localGroupsIntro')}
            referButtonLabel={t('referButton')}
          />
        )}

      {academicCollaborations.length > 0 && (
        <AcademicCollaborationsSection
          id="academic-collaborations"
          collaborations={academicCollaborations}
          heading={t('academicCollaborationsHeading')}
          intro={t('academicCollaborationsIntro')}
        />
      )}

      {community?.members?.nodes && community.members.nodes.length > 0 && (
        <GovernanceSection
          id="community-liaisons"
          title={t('communityLiaisonsHeading')}
          members={community.members.nodes}
        />
      )}
    </>
  )
}

async function renderBlog(
  page: WPPage,
  blogEntries: FeedEntry[],
  unavailable: boolean,
  events: EventView[],
  locale: string
) {
  const t = await getTranslations('blog')
  const current = paginate(blogEntries, 1, blogPageSize(page))
  return (
    <>
      {await UpcomingEventsStrip({ events, locale })}
      {/* Pulled towards the cards, and kept above them so it can be clicked. */}
      <div className="cdcf-section relative z-10 -mb-28 pb-0">
        <SearchBox />
        {unavailable && <ArticlesUnavailable message={t('unavailable')} />}
      </div>
      <BlogFeed
        entries={current?.entries ?? []}
        substackLabels={{
          badge: t('substackBadge'),
          language: locale === 'en' ? null : t('inEnglish'),
        }}
      />
      {await BlogNav({
        page: 1,
        totalPages: current?.totalPages ?? 1,
        years: groupByMonth(blogEntries).map(({ year }) => year),
      })}
      <NewsletterSignup
        heading={t('newsletterHeading')}
        body={t('newsletterBody')}
        button={t('newsletterButton')}
      />
    </>
  )
}

/** Events page: the editor's intro, then upcoming and past events. */
async function renderEvents(page: WPPage, events: EventView[], locale: string) {
  return (
    <>
      {page.content && <TextSection heading="" body={page.content} />}
      {await EventsListing({ events, locale })}
    </>
  )
}

function renderContact(page: WPPage) {
  const contact = page.contactFields
  return (
    <>
      {(contact?.contactBody || page.content) && (
        <TextSection
          heading=""
          body={contact?.contactBody || page.content || ''}
        />
      )}
    </>
  )
}

function renderGovernanceTOC(
  page: WPPage,
  childPages: WPChildPage[],
  parentPath: string,
  note: ReactNode
) {
  return (
    <>
      {page.content && (
        <TextSection heading="" body={page.content} note={note} />
      )}
      <GovernanceTOC pages={childPages} parentPath={parentPath} />
    </>
  )
}

function renderDefault(
  page: WPPage,
  note: ReactNode,
  isLogoSymbolism?: boolean,
  fishExplanationHtml?: string
) {
  if (!page.content) return null
  return (
    <TextSection
      heading=""
      body={page.content}
      note={note}
      width="full"
      isLogoSymbolism={isLogoSymbolism}
      fishExplanationHtml={fishExplanationHtml}
    />
  )
}
