// ─── Shared fragments ────────────────────────────────────────────────

const IMAGE_FRAGMENT = `
  sourceUrl
  altText
  mediaDetails {
    width
    height
  }
`

const HERO_FRAGMENT = `
  hero {
    heroBgStyle
    heroBgColor
    heroShowLogo
    heroAlignment
    heroTagline
    heroSubtitle
    heroBackgroundImage {
      node {
        ${IMAGE_FRAGMENT}
      }
    }
    heroPrimaryBtnLabel
    heroPrimaryBtnUrl
    heroSecondaryBtnLabel
    heroSecondaryBtnUrl
  }
`

const CTA_FRAGMENT = `
  cta {
    ctaStyle
    ctaHeading
    ctaDescription
    ctaPrimaryBtnLabel
    ctaPrimaryBtnUrl
    ctaSecondaryBtnLabel
    ctaSecondaryBtnUrl
  }
`

const TEAM_MEMBER_FIELDS = `
  title
  content
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  teamMemberFields {
    memberRole
    memberTitle
    memberLinkedinUrl
    memberGithubUrl
  }
`

const PROJECT_FIELDS = `
  title
  slug
  content
  excerpt
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  projectFields {
    projectStatus
    projectRepoUrl
    projectUrl
    projectLicense
    projectCategory
    projectLeads(first: 50) {
      nodes {
        ... on TeamMember {
          ${TEAM_MEMBER_FIELDS}
        }
      }
    }
  }
  projectRepoUrls
  projectTags {
    nodes {
      name
    }
  }
`

const CHANNEL_FIELDS = `
  title
  channelFields {
    channelIcon
    channelUrl
    channelDescription
  }
`

const LOCAL_GROUP_FIELDS = `
  title
  localGroupFields {
    groupLocation
    groupUrl
    groupDescription
  }
`

const ACADEMIC_COLLABORATION_CARD_FIELDS = `
  title
  slug
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  collaborationFields {
    collabUniversity
    collabDepartment
    collabLocation
    collabDescription
  }
`

const ACADEMIC_COLLABORATION_FIELDS = `
  title
  slug
  content
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  collaborationFields {
    collabUniversity
    collabDepartment
    collabLocation
    collabDescription
    collabWebsiteUrl
    collabProjects(first: 50) {
      nodes {
        ... on Project {
          ${PROJECT_FIELDS}
        }
      }
    }
    collabGovernance(first: 50) {
      nodes {
        ... on TeamMember {
          ${TEAM_MEMBER_FIELDS}
        }
      }
    }
  }
`

const COMMUNITY_PROJECT_FIELDS = `
  title
  slug
  content
  excerpt
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  communityProjectFields {
    projectCategory
    projectUrl
    projectGithubUrl
  }
  projectTags {
    nodes {
      name
    }
  }
`

const SPONSOR_FIELDS = `
  databaseId
  title
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  sponsorFields {
    sponsorTier
    sponsorUrl
  }
`

const PARTNER_FIELDS = `
  databaseId
  title
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  partnerFields {
    partnerUrl
  }
`

// ─── Page fields ─────────────────────────────────────────────────────
// Shared by the public slug query (under `translation`) and the by-id
// preview query, so both render through the same PageRenderer pipeline.

const PAGE_FIELDS = `
  databaseId
  title
  slug
  uri
  content
  template {
    templateName
  }
  ${HERO_FRAGMENT}
  ${CTA_FRAGMENT}
  aboutFields {
    teamMembers(first: 50) {
      nodes {
        ... on TeamMember {
          ${TEAM_MEMBER_FIELDS}
        }
      }
    }
    ecclesialCouncil(first: 50) {
      nodes {
        ... on TeamMember {
          ${TEAM_MEMBER_FIELDS}
        }
      }
    }
    technicalCouncil(first: 50) {
      nodes {
        ... on TeamMember {
          ${TEAM_MEMBER_FIELDS}
        }
      }
    }
    governanceColumns
  }
  projectsPageFields {
    showFilters
    gridColumns
    communityProjects(first: 50) {
      nodes {
        ... on CommunityProject {
          ${COMMUNITY_PROJECT_FIELDS}
        }
      }
    }
  }
  communityFields {
    channels(first: 50) {
      nodes {
        ... on CommunityChannel {
          ${CHANNEL_FIELDS}
        }
      }
    }
    localGroups(first: 50) {
      nodes {
        ... on LocalGroup {
          ${LOCAL_GROUP_FIELDS}
        }
      }
    }
    members(first: 50) {
      nodes {
        ... on TeamMember {
          ${TEAM_MEMBER_FIELDS}
        }
      }
    }
    academicCollaborations(first: 50) {
      nodes {
        ... on AcademicCollaboration {
          ${ACADEMIC_COLLABORATION_CARD_FIELDS}
        }
      }
    }
  }
  blogFields {
    maxPosts
  }
  contactFields {
    contactBody
  }
  donateFields {
    donateAppealBody
    donatePresetAmounts
    donateTaxDisclaimer
    donateThankYouBody
  }
`

// A tag's English slug is its address in every language (`lib/blog-tags.ts`).
const TAG_NODE_FIELDS = `
  name
  slug
  translation(language: EN) {
    slug
  }
`

const TAG_FIELDS = `
  tags {
    nodes {
      ${TAG_NODE_FIELDS}
    }
  }
`

// ─── Post fields ─────────────────────────────────────────────────────
// Shared by the public slug query (under `translation`) and the by-id
// preview query.

// Where an article imported from Substack belongs; see isSubstackOriginal().
const SUBSTACK_FIELDS = `
  postSettings {
    substackUrl
    translatedFrom
  }
`

const POST_FIELDS = `
  databaseId
  title
  slug
  date
  modified
  content
  excerpt
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  author {
    node {
      name
      slug
    }
  }
  ${TAG_FIELDS}
  ${SUBSTACK_FIELDS}
`

// Lighter selection for post cards (blog listing, author archive).
// Without `content`: lists show the excerpt, and full articles could push a
// page of 100 past the 2 MB that Next.js will cache.
const POST_CARD_FIELDS = `
  title
  slug
  date
  dateGmt
  excerpt
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  author {
    node {
      name
      slug
    }
  }
  ${TAG_FIELDS}
  postSettings {
    hideFromBlog
    substackUrl
    translatedFrom
  }
`

// Author (WP user) fields. authorProfile is the ACF link to a team_member; it
// only resolves once the theme's user field group is deployed, so it is kept
// out of the public post queries to avoid coupling blog rendering to it.
const AUTHOR_FIELDS = `
  databaseId
  name
  nickname
  firstName
  lastName
  slug
  description
  url
  avatar {
    url
  }
  authorProfile {
    authorTeamMember {
      nodes {
        ... on TeamMember {
          databaseId
        }
      }
    }
  }
`

// ─── Page query ──────────────────────────────────────────────────────

export const GET_PAGE_BY_SLUG = `
  query GetPage($slug: ID!, $language: LanguageCodeEnum!) {
    page(id: $slug, idType: URI) {
      title
      slug
      content
      template {
        templateName
      }
      translation(language: $language) {
        ${PAGE_FIELDS}
      }
    }
  }
`

// ─── Preview queries (by database id, draft-capable) ─────────────────
// Drafts have no public URI/slug until first publish, so preview must
// look posts up by database id with an authenticated request.

export const GET_PAGE_BY_ID = `
  query GetPageById($id: ID!) {
    page(id: $id, idType: DATABASE_ID) {
      ${PAGE_FIELDS}
    }
  }
`

export const GET_POST_BY_ID = `
  query GetPostById($id: ID!) {
    post(id: $id, idType: DATABASE_ID) {
      ${POST_FIELDS}
    }
  }
`

// Where an automatically translated article or page comes from. Asked for
// separately from its text: a WordPress without the field (the website goes live
// first in a deploy) rejects the whole query.
const TRANSLATIONS_OF_ORIGIN = `
  language { code }
  translations {
    slug
    uri
    language { code }
  }
`

const TRANSLATION_ORIGIN_FIELDS = `
  ${TRANSLATIONS_OF_ORIGIN}
  origin: postSettings { translatedFrom translationReviewed }
`
export const GET_TRANSLATION_ORIGIN = `
  query GetTranslationOrigin($slug: ID!, $language: LanguageCodeEnum!) {
    post(id: $slug, idType: SLUG) {
      translation(language: $language) {
        ${TRANSLATION_ORIGIN_FIELDS}
      }
    }
  }
`

export const GET_PAGE_TRANSLATION_ORIGIN = `
  query GetPageTranslationOrigin($id: ID!) {
    page(id: $id, idType: DATABASE_ID) {
      ${TRANSLATIONS_OF_ORIGIN}
      origin: pageTranslation { translatedFrom translationReviewed }
    }
  }
`

export const GET_TRANSLATION_ORIGIN_BY_ID = `
  query GetTranslationOriginById($id: ID!) {
    post(id: $id, idType: DATABASE_ID) {
      ${TRANSLATION_ORIGIN_FIELDS}
    }
  }
`

export const GET_PROJECT_BY_ID = `
  query GetProjectById($id: ID!) {
    project(id: $id, idType: DATABASE_ID) {
      ${PROJECT_FIELDS}
    }
  }
`

export const GET_ACADEMIC_COLLABORATION_BY_ID = `
  query GetAcademicCollaborationById($id: ID!) {
    academicCollaboration(id: $id, idType: DATABASE_ID) {
      ${ACADEMIC_COLLABORATION_FIELDS}
    }
  }
`

// ─── Posts query ─────────────────────────────────────────────────────

export const GET_POSTS = `
  query GetPosts($language: LanguageCodeFilterEnum, $after: String) {
    # 100 is the WPGraphQL maximum; getPosts() follows pageInfo for the rest.
    posts(where: { language: $language }, first: 100, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        ${POST_CARD_FIELDS}
      }
    }
  }
`

// The full texts, for search. 25 at a time: Next.js does not cache an answer
// above 2 MB, and an article can run to tens of thousands of characters.
export const GET_POST_CONTENTS = `
  query GetPostContents($language: LanguageCodeFilterEnum, $after: String) {
    posts(where: { language: $language }, first: 25, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        slug
        content
      }
    }
  }
`

// Empty tags too: one that only Substack articles carry can still be given
// names in WordPress.
export const GET_TAGS = `
  query GetTags($language: LanguageCodeFilterEnum, $after: String) {
    tags(where: { language: $language, hideEmpty: false }, first: 100, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        ${TAG_NODE_FIELDS}
      }
    }
  }
`

// ─── Posts by author (author archive) ───────────────────────────────

export const GET_POSTS_BY_AUTHOR = `
  query GetPostsByAuthor($authorName: String!, $language: LanguageCodeFilterEnum, $first: Int = 50) {
    posts(where: { authorName: $authorName, language: $language }, first: $first) {
      nodes {
        ${POST_CARD_FIELDS}
      }
    }
  }
`

// ─── Author queries ──────────────────────────────────────────────────
// WPGraphQL only exposes users that have published posts to public requests,
// which is exactly the set we want for author pages.

export const GET_AUTHOR_BY_SLUG = `
  query GetAuthorBySlug($slug: ID!) {
    user(id: $slug, idType: SLUG) {
      ${AUTHOR_FIELDS}
    }
  }
`

export const GET_AUTHORS = `
  query GetAuthors {
    users(where: { hasPublishedPosts: POST }, first: 100) {
      nodes {
        ${AUTHOR_FIELDS}
      }
    }
  }
`

// People who write on Substack, published apart from `users` (which hides those
// without WordPress articles). A query of its own: a WordPress without the
// field rejects it, and only these authors go missing.
export const GET_SUBSTACK_AUTHORS = `
  query GetSubstackAuthors {
    substackAuthors {
      databaseId
      handle
      name
      firstName
      lastName
      description
      url
      teamMemberId
    }
  }
`

// Translated team_member profile behind an author, fetched by database id.
export const GET_TEAM_MEMBER_BY_ID = `
  query GetTeamMemberById($id: ID!, $language: LanguageCodeEnum!) {
    teamMember(id: $id, idType: DATABASE_ID) {
      translation(language: $language) {
        slug
        ${TEAM_MEMBER_FIELDS}
      }
    }
  }
`

// ─── Projects queries ───────────────────────────────────────────────

export const GET_PROJECTS = `
  query GetProjects($language: LanguageCodeFilterEnum) {
    projects(where: { language: $language }, first: 100) {
      nodes {
        ${PROJECT_FIELDS}
      }
    }
  }
`

export const GET_PROJECT_BY_SLUG = `
  query GetProject($slug: ID!, $language: LanguageCodeEnum!) {
    project(id: $slug, idType: SLUG) {
      translation(language: $language) {
        ${PROJECT_FIELDS}
      }
    }
  }
`

// ─── Sponsors query ──────────────────────────────────────────────────

// Sponsors and partners appear in their "Order" (page attributes) in
// wp-admin, lowest first; equal orders fall back to oldest first.
export const GET_SPONSORS = `
  query GetSponsors($language: LanguageCodeFilterEnum) {
    sponsors(
      where: {
        language: $language
        orderby: [{ field: MENU_ORDER, order: ASC }, { field: DATE, order: ASC }]
      }
      first: 100
    ) {
      nodes {
        ${SPONSOR_FIELDS}
      }
    }
  }
`

// ─── Partners query ──────────────────────────────────────────────────

export const GET_PARTNERS = `
  query GetPartners($language: LanguageCodeFilterEnum) {
    partners(
      where: {
        language: $language
        orderby: [{ field: MENU_ORDER, order: ASC }, { field: DATE, order: ASC }]
      }
      first: 100
    ) {
      nodes {
        ${PARTNER_FIELDS}
      }
    }
  }
`

// ─── Single post by slug ────────────────────────────────────────────

export const GET_POST_BY_SLUG = `
  query GetPostBySlug($slug: ID!, $language: LanguageCodeEnum!) {
    post(id: $slug, idType: SLUG) {
      translation(language: $language) {
        ${POST_FIELDS}
      }
    }
  }
`

// ─── Academic Collaboration detail query ────────────────────────────

export const GET_ACADEMIC_COLLABORATION_BY_SLUG = `
  query GetAcademicCollaboration($slug: ID!, $language: LanguageCodeEnum!) {
    academicCollaboration(id: $slug, idType: SLUG) {
      translation(language: $language) {
        ${ACADEMIC_COLLABORATION_FIELDS}
      }
    }
  }
`

// ─── Child pages query (Governance TOC) ─────────────────────────────

export const GET_CHILD_PAGES = `
  query GetChildPages($parentId: ID!, $language: LanguageCodeFilterEnum) {
    pages(where: { parent: $parentId, language: $language, orderby: { field: MENU_ORDER, order: ASC } }, first: 50) {
      nodes {
        title
        slug
        modified
      }
    }
  }
`

// ─── All pages query (sitemap) ──────────────────────────────────────

export const GET_ALL_PAGES = `
  query GetAllPages($language: LanguageCodeFilterEnum) {
    pages(where: { language: $language }, first: 100) {
      nodes {
        slug
        uri
        modifiedGmt
        translations {
          language { code }
          uri
        }
      }
    }
  }
`

// ─── Posts query (sitemap) ──────────────────────────────────────────

export const GET_POSTS_FOR_SITEMAP = `
  query GetPostsForSitemap($language: LanguageCodeFilterEnum) {
    posts(where: { language: $language }, first: 1000) {
      nodes {
        slug
        dateGmt
        modifiedGmt
        postSettings {
          hideFromBlog
          substackUrl
          translatedFrom
        }
        translations {
          language { code }
          slug
        }
      }
    }
  }
`

// ─── Projects query (sitemap) ───────────────────────────────────────

export const GET_PROJECTS_FOR_SITEMAP = `
  query GetProjectsForSitemap($language: LanguageCodeFilterEnum) {
    projects(where: { language: $language }, first: 100) {
      nodes {
        slug
        dateGmt
        modifiedGmt
        translations {
          language { code }
          slug
        }
      }
    }
  }
`

export const GET_ACADEMIC_COLLABORATIONS_FOR_SITEMAP = `
  query GetAcademicCollaborationsForSitemap($language: LanguageCodeFilterEnum) {
    academicCollaborations(where: { language: $language }, first: 100) {
      nodes {
        slug
        dateGmt
        modifiedGmt
        translations {
          language { code }
          slug
        }
      }
    }
  }
`

// ─── Donatable projects (designation picker) ─────────────────────────

export const GET_DONATABLE_PROJECTS = `
  query GetDonatableProjects($language: LanguageCodeFilterEnum) {
    projects(where: { language: $language }, first: 100) {
      nodes {
        slug
        title
        projectFields {
          projectAcceptsDonations
        }
        # The English post is the source of truth for the donation flag and
        # the reporting slug: Polylang gives each language its own slug and
        # its own copy of the ACF field.
        translation(language: EN) {
          slug
          title
          projectFields {
            projectAcceptsDonations
          }
        }
      }
    }
  }
`

// Every English page's path and its translation's path in one language,
// so the header and footer can link straight to the real localized URL
// instead of through the canonical redirect.
export const GET_LOCALIZED_PAGE_PATHS = `
  query GetLocalizedPagePaths($language: LanguageCodeEnum!) {
    pages(where: { language: EN }, first: 200) {
      nodes {
        uri
        translation(language: $language) {
          uri
        }
      }
    }
  }
`

// ─── Events ──────────────────────────────────────────────────────────
// English is the single source for an event's shared fields: each node
// carries its own copy (the fallback when there is no English sibling) and
// the English sibling's under `english`. Related posts are resolved to the
// page language through `$lang: LanguageCodeEnum!`, which every query
// using these fragments must declare.

const EVENT_ORGANIZER_NODE = `
  ... on Partner {
    partner: translation(language: $lang) {
      title
      featuredImage {
        node {
          ${IMAGE_FRAGMENT}
        }
      }
      partnerFields {
        partnerUrl
      }
    }
  }
  ... on AcademicCollaboration {
    academic: translation(language: $lang) {
      title
      slug
      collaborationFields {
        collabUniversity
        collabDepartment
        collabWebsiteUrl
      }
    }
  }
`

const EVENT_LOCAL_FIELDS = `
  databaseId
  title
  slug
  content
  excerpt
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  eventFields {
    eventVenueName
    eventCity
    eventHighlights
    eventWriteup
  }
`

const EVENT_SHARED_FIELDS = `
  eventFields {
    eventStart
    eventEnd
    eventTimezone
    eventAttendance
    eventStreetAddress
    eventPostalCode
    eventRegion
    eventCountry
    eventStatus
    eventPreviousStart
    eventRegistrationUrl
    eventPrice
    eventPriceCurrency
    eventSeries(first: 1) {
      nodes {
        ... on EventSeries {
          translation(language: $lang) {
            slug
            title
          }
        }
      }
    }
    eventOrganizers(first: 50) {
      nodes {
        ${EVENT_ORGANIZER_NODE}
      }
    }
    eventPress(first: 100) {
      nodes {
        ... on PressArticle {
          databaseId
          title
          pressArticleFields {
            pressOutlet
            pressUrl
            pressLanguage
            pressDate
          }
        }
      }
    }
  }
`

const EVENT_FIELDS = `
  ${EVENT_LOCAL_FIELDS}
  ${EVENT_SHARED_FIELDS}
  english: translation(language: EN) {
    ${EVENT_SHARED_FIELDS}
  }
`

const EVENT_SERIES_ORGANIZERS = `
  eventSeriesFields {
    seriesOrganizers(first: 50) {
      nodes {
        ${EVENT_ORGANIZER_NODE}
      }
    }
  }
`

const EVENT_SERIES_FIELDS = `
  databaseId
  title
  slug
  content
  excerpt
  featuredImage {
    node {
      ${IMAGE_FRAGMENT}
    }
  }
  ${EVENT_SERIES_ORGANIZERS}
  english: translation(language: EN) {
    ${EVENT_SERIES_ORGANIZERS}
  }
`

export const GET_EVENTS = `
  query GetEvents(
    $language: LanguageCodeFilterEnum
    $lang: LanguageCodeEnum!
    $after: String
  ) {
    # WPGraphQL caps a page at 100 nodes by default (graphql_connection_max_query_amount);
    # getEvents() follows pageInfo for the rest.
    events(where: { language: $language }, first: 100, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        ${EVENT_FIELDS}
      }
    }
  }
`

export const GET_EVENT_BY_SLUG = `
  query GetEvent($slug: ID!, $lang: LanguageCodeEnum!) {
    event(id: $slug, idType: SLUG) {
      translation(language: $lang) {
        ${EVENT_FIELDS}
      }
    }
  }
`

export const GET_EVENT_BY_ID = `
  query GetEventById($id: ID!, $lang: LanguageCodeEnum!) {
    event(id: $id, idType: DATABASE_ID) {
      ${EVENT_FIELDS}
    }
  }
`

export const GET_EVENT_SERIES_BY_SLUG = `
  query GetEventSeries($slug: ID!, $lang: LanguageCodeEnum!) {
    eventSeries(id: $slug, idType: SLUG) {
      translation(language: $lang) {
        ${EVENT_SERIES_FIELDS}
      }
    }
  }
`

export const GET_EVENT_SERIES_BY_ID = `
  query GetEventSeriesById($id: ID!, $lang: LanguageCodeEnum!) {
    eventSeries(id: $id, idType: DATABASE_ID) {
      ${EVENT_SERIES_FIELDS}
    }
  }
`

export const GET_EVENTS_FOR_SITEMAP = `
  query GetEventsForSitemap($language: LanguageCodeFilterEnum, $after: String) {
    # WPGraphQL caps a page at 100 nodes by default (graphql_connection_max_query_amount);
    # the getter follows pageInfo for the rest.
    events(where: { language: $language }, first: 100, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        slug
        dateGmt
        modifiedGmt
        translations {
          language { code }
          slug
        }
      }
    }
  }
`

export const GET_EVENT_SERIES_FOR_SITEMAP = `
  query GetEventSeriesForSitemap($language: LanguageCodeFilterEnum, $after: String) {
    # WPGraphQL caps a page at 100 nodes by default (graphql_connection_max_query_amount);
    # the getter follows pageInfo for the rest.
    eventSeriesItems(where: { language: $language }, first: 100, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        slug
        dateGmt
        modifiedGmt
        translations {
          language { code }
          slug
        }
      }
    }
  }
`
