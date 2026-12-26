import type { Locale } from '@/src/i18n/routing'

// ─── Shared types ────────────────────────────────────────────────────

export interface WPImage {
  sourceUrl: string
  altText: string
  mediaDetails?: {
    width: number
    height: number
  }
}

export interface WPFeaturedImage {
  node: WPImage
}

// ─── Hero ACF fields ─────────────────────────────────────────────────

export interface HeroFields {
  heroBgStyle: string[] | null
  heroBgColor: string | null
  heroShowLogo: boolean
  heroAlignment: string[] | null
  heroTagline: string | null
  heroSubtitle: string | null
  heroBackgroundImage: { node: WPImage } | null
  heroPrimaryBtnLabel: string | null
  heroPrimaryBtnUrl: string | null
  heroSecondaryBtnLabel: string | null
  heroSecondaryBtnUrl: string | null
}

// ─── CTA ACF fields ─────────────────────────────────────────────────

export interface CTAFields {
  ctaStyle: string[] | null
  ctaHeading: string | null
  ctaDescription: string | null
  ctaPrimaryBtnLabel: string | null
  ctaPrimaryBtnUrl: string | null
  ctaSecondaryBtnLabel: string | null
  ctaSecondaryBtnUrl: string | null
}

// ─── CPT types ───────────────────────────────────────────────────────

export interface WPProject {
  title: string
  slug: string
  content: string | null
  excerpt: string | null
  featuredImage: WPFeaturedImage | null
  projectFields: {
    projectStatus: string[] | null
    projectRepoUrl: string | null
    projectUrl: string | null
    projectLicense: string | null
    projectCategory: string | null
    projectLeads: { nodes: WPTeamMember[] } | null
  }
  projectRepoUrls: string[] | null
  projectTags: { nodes: { name: string }[] }
}

export interface WPTeamMember {
  title: string
  content: string | null
  featuredImage: WPFeaturedImage | null
  teamMemberFields: {
    memberRole: string | null
    memberTitle: string | null
    memberLinkedinUrl: string | null
    memberGithubUrl: string | null
  }
}

export interface WPSponsor {
  databaseId: number
  title: string
  featuredImage: WPFeaturedImage | null
  sponsorFields: {
    sponsorTier: string[] | null
    sponsorUrl: string | null
  }
}

export interface WPPartner {
  databaseId: number
  title: string
  featuredImage: WPFeaturedImage | null
  partnerFields: {
    partnerUrl: string | null
  }
}

export interface WPCommunityChannel {
  title: string
  channelFields: {
    channelIcon: string | null
    channelUrl: string | null
    channelDescription: string | null
  }
}

export interface WPLocalGroup {
  title: string
  localGroupFields: {
    groupLocation: string | null
    groupUrl: string | null
    groupDescription: string | null
  }
}

export interface WPAcademicCollaboration {
  title: string
  slug: string
  content: string | null
  featuredImage: WPFeaturedImage | null
  collaborationFields: {
    collabUniversity: string | null
    collabDepartment: string | null
    collabLocation: string | null
    collabDescription: string | null
    collabWebsiteUrl: string | null
    collabProjects: { nodes: WPProject[] } | null
    collabGovernance: { nodes: WPTeamMember[] } | null
  }
}

export interface WPCommunityProject {
  title: string
  slug: string
  content: string | null
  excerpt: string | null
  featuredImage: WPFeaturedImage | null
  communityProjectFields: {
    projectCategory: string | null
    projectUrl: string | null
    projectGithubUrl: string | null
  }
  projectTags: { nodes: { name: string }[] }
}

// ─── Page types ──────────────────────────────────────────────────────

/**
 * A WordPress user_nicename — login-derived. Branded so it can't be passed
 * where a public, derived author slug is expected; keep it out of public URLs
 * (build those from deriveAuthorSlug instead). It's the correct key for
 * WPGraphQL/author lookups, so fetchers accept it.
 */
export type Nicename = string & { readonly __brand: 'Nicename' }

/** An article's tag. Each language has its own, linked as translations. */
export interface WPTag {
  name: string
  slug: string
  /** The English tag; null when it has none. */
  translation: { slug: string } | null
}

export interface WPPost {
  databaseId?: number
  title: string
  slug: string
  date: string
  /** Publication time in UTC, without a zone designator. */
  dateGmt?: string | null
  modified?: string
  /** Absent in lists, which do not fetch it. */
  content?: string | null
  excerpt: string | null
  featuredImage: WPFeaturedImage | null
  author: {
    node: {
      name: string
      slug: Nicename
    }
  }
  tags: {
    nodes: WPTag[]
  }
  postSettings: {
    /** Only in lists, which leave such articles out. */
    hideFromBlog?: boolean | null
    /** Address on Substack of the original, if it was published there. */
    substackUrl?: string | null
    /** Locale of the original (an ACF select, hence a list); empty if none. */
    translatedFrom?: (string | null)[] | null
  } | null
}

/** What WordPress says about where an article was translated from. */
export interface WPTranslationOrigin {
  language: { code: string } | null
  origin: {
    /** Locale of the original (an ACF select, hence a list); empty if none. */
    translatedFrom: (string | null)[] | null
    translationReviewed?: boolean | null
  } | null
  /** Its other languages, as far as they are public. */
  translations:
    | { slug: string; uri?: string | null; language: { code: string } | null }[]
    | null
}

/** The original of an automatically translated article or page. */
export interface TranslationOrigin {
  locale: Locale
  /** Its address without a language prefix; null when it is not public. */
  path: string | null
}

// A WordPress user that authors posts. Profile data (photo, role, bio, social
// links) is sourced from an optionally-linked team_member so it can be
// translated; core fields are the fallback. See lib/author-profile.ts.
export interface WPAuthor {
  databaseId: number
  name: string
  nickname: string | null
  firstName: string | null
  lastName: string | null
  /** WordPress user_nicename. The correct key for author lookups, but not for
   *  building public URLs — use deriveAuthorSlug() so the nicename/login isn't
   *  exposed (it's only accepted as a resolution fallback). The Nicename brand
   *  enforces this at the type level. See lib/author-profile.ts. */
  slug: Nicename
  description: string | null
  url: string | null
  avatar: { url: string | null } | null
  authorProfile: {
    authorTeamMember: { nodes: { databaseId: number }[] } | null
  } | null
}

/** A user with a Substack handle, as the theme's `substackAuthors` lists them. */
export interface WPSubstackAuthor {
  databaseId: number
  /** Lowercase, without the "@". */
  handle: string
  name: string
  firstName: string | null
  lastName: string | null
  description: string | null
  url: string | null
  /** Their linked team_member bio. */
  teamMemberId: number | null
}

export interface WPPage {
  databaseId: number
  title: string
  slug: string
  /** Real Polylang uri (locale-prefixed, e.g. "/it/about-2/"); the page's one canonical path. */
  uri: string
  content: string | null
  template: {
    templateName: string
  }
  hero: HeroFields | null
  cta: CTAFields | null
  aboutFields: {
    teamMembers: { nodes: WPTeamMember[] } | null
    ecclesialCouncil: { nodes: WPTeamMember[] } | null
    technicalCouncil: { nodes: WPTeamMember[] } | null
    governanceColumns: string[] | null
  } | null
  projectsPageFields: {
    showFilters: boolean | null
    gridColumns: string[] | null
    communityProjects: { nodes: WPCommunityProject[] } | null
  } | null
  communityFields: {
    channels: { nodes: WPCommunityChannel[] } | null
    localGroups: { nodes: WPLocalGroup[] } | null
    members: { nodes: WPTeamMember[] } | null
    academicCollaborations: { nodes: WPAcademicCollaboration[] } | null
  } | null
  blogFields: {
    maxPosts: number | null
  } | null
  contactFields: {
    contactBody: string | null
  } | null
  donateFields: {
    donateAppealBody: string | null
    donatePresetAmounts: string | null
    donateTaxDisclaimer: string | null
    donateThankYouBody: string | null
  } | null
}

// ─── Events ──────────────────────────────────────────────────────────
// Raw WPGraphQL shapes. Organizer and series nodes are resolved to the
// page language with `translation(language: $lang)`, aliased per type, so
// an organizer node carries exactly one of `partner` / `academic` (null
// when that post has no translation in the page language).

export interface WPEventOrganizerNode {
  partner?: {
    title: string
    featuredImage: WPFeaturedImage | null
    partnerFields: { partnerUrl: string | null } | null
  } | null
  academic?: {
    title: string
    slug: string
    collaborationFields: {
      collabUniversity: string | null
      collabDepartment: string | null
      collabWebsiteUrl: string | null
    } | null
  } | null
}

export interface WPPressArticle {
  databaseId: number
  title: string
  pressArticleFields: {
    pressOutlet: string | null
    pressUrl: string | null
    pressLanguage: string[] | null
    pressDate: string | null
  } | null
}

/** Fields read only from the English event (see the events design spec). */
export interface WPEventShared {
  eventStart: string | null
  eventEnd: string | null
  eventTimezone: string[] | null
  eventAttendance: string[] | null
  eventStreetAddress: string | null
  eventPostalCode: string | null
  eventRegion: string | null
  eventCountry: string[] | null
  eventStatus: string[] | null
  eventPreviousStart: string | null
  eventRegistrationUrl: string | null
  eventPrice: number | null
  eventPriceCurrency: string[] | null
  eventSeries: {
    nodes: { translation: { slug: string; title: string } | null }[]
  } | null
  eventOrganizers: { nodes: WPEventOrganizerNode[] } | null
  eventPress: { nodes: WPPressArticle[] } | null
}

export interface WPEventNode {
  databaseId: number
  slug: string
  title: string
  content: string | null
  excerpt: string | null
  featuredImage: WPFeaturedImage | null
  /** Local (translated) fields plus this post's own copy of the shared ones. */
  eventFields:
    | (WPEventShared & {
        eventVenueName: string | null
        eventCity: string | null
        eventHighlights: string | null
        eventWriteup: string | null
      })
    | null
  /** The English sibling; null when there is none. */
  english: { eventFields: WPEventShared | null } | null
}

export interface WPEventSeriesNode {
  databaseId: number
  slug: string
  title: string
  content: string | null
  excerpt: string | null
  featuredImage: WPFeaturedImage | null
  eventSeriesFields: {
    seriesOrganizers: { nodes: WPEventOrganizerNode[] } | null
  } | null
  english: {
    eventSeriesFields: {
      seriesOrganizers: { nodes: WPEventOrganizerNode[] } | null
    } | null
  } | null
}
