import { wpQuery } from './client'
import { isListed, listedTranslations } from '../article-address'
import {
  GET_ACADEMIC_COLLABORATION_BY_ID,
  GET_ACADEMIC_COLLABORATION_BY_SLUG,
  GET_ALL_PAGES,
  GET_AUTHORS,
  GET_SUBSTACK_AUTHORS,
  GET_AUTHOR_BY_SLUG,
  GET_CHILD_PAGES,
  GET_PAGE_BY_ID,
  GET_PAGE_BY_SLUG,
  GET_POST_BY_ID,
  GET_POST_BY_SLUG,
  GET_POST_CONTENTS,
  GET_POSTS,
  GET_POSTS_BY_AUTHOR,
  GET_TEAM_MEMBER_BY_ID,
  GET_POSTS_FOR_SITEMAP,
  GET_PROJECTS,
  GET_PROJECTS_FOR_SITEMAP,
  GET_ACADEMIC_COLLABORATIONS_FOR_SITEMAP,
  GET_PROJECT_BY_ID,
  GET_PROJECT_BY_SLUG,
  GET_SPONSORS,
  GET_TAGS,
  GET_PARTNERS,
  GET_TRANSLATION_ORIGIN,
  GET_TRANSLATION_ORIGIN_BY_ID,
  GET_PAGE_TRANSLATION_ORIGIN,
  GET_DONATABLE_PROJECTS,
  GET_LOCALIZED_PAGE_PATHS,
  GET_EVENTS,
  GET_EVENT_BY_SLUG,
  GET_EVENT_BY_ID,
  GET_EVENT_SERIES_BY_SLUG,
  GET_EVENT_SERIES_BY_ID,
  GET_EVENTS_FOR_SITEMAP,
  GET_EVENT_SERIES_FOR_SITEMAP,
} from './queries'
import { wpTags } from '../blog-tags'
import { locales } from '@/src/i18n/routing'
import type {
  Nicename,
  TranslationOrigin,
  WPAcademicCollaboration,
  WPAuthor,
  WPSubstackAuthor,
  WPEventNode,
  WPEventSeriesNode,
  WPPage,
  WPPost,
  WPProject,
  WPSponsor,
  WPTag,
  WPPartner,
  WPTeamMember,
  WPTranslationOrigin,
} from './types'
import {
  linkedTeamMemberId,
  resolveAuthorProfile,
  type AuthorProfile,
} from '../author-profile'
import { withoutLocalePrefix } from '../canonical'
import {
  toEventSeriesView,
  toEventView,
  type EventSeriesView,
  type EventView,
} from '../events/model'

interface FetchOptions {
  tags?: string[]
}

// Map next-intl locale codes to Polylang language codes
const LOCALE_MAP: Record<string, string> = {
  en: 'EN',
  it: 'IT',
  es: 'ES',
  fr: 'FR',
  pt: 'PT',
  de: 'DE',
}

function langCode(locale: string): string {
  return LOCALE_MAP[locale] || 'EN'
}

export async function getPage(
  slug: string,
  locale: string
): Promise<WPPage | null> {
  try {
    const uri = slug === '/' ? '/' : `/${slug}`

    const data = await wpQuery<{
      page: { translation: WPPage | null } | null
    }>(GET_PAGE_BY_SLUG, { slug: uri, language: langCode(locale) })

    // Fall back to the English version if no translation exists
    const translated = data.page?.translation ?? null
    if (translated) return translated

    if (locale !== 'en') {
      const fallback = await wpQuery<{
        page: { translation: WPPage | null } | null
      }>(GET_PAGE_BY_SLUG, { slug: uri, language: 'EN' })
      return fallback.page?.translation ?? null
    }

    return null
  } catch (error) {
    console.error('Failed to fetch page:', error)
    return null
  }
}

export async function getPostBySlug(
  slug: string,
  locale: string
): Promise<WPPost | null> {
  try {
    const data = await wpQuery<{
      post: { translation: WPPost | null } | null
    }>(GET_POST_BY_SLUG, { slug, language: langCode(locale) })

    const translated = data.post?.translation ?? null
    if (translated) return translated

    if (locale !== 'en') {
      const fallback = await wpQuery<{
        post: { translation: WPPost | null } | null
      }>(GET_POST_BY_SLUG, { slug, language: 'EN' })
      return fallback.post?.translation ?? null
    }

    return null
  } catch (error) {
    console.error('Failed to fetch post:', error)
    return null
  }
}

function toTranslationOrigin(
  post: WPTranslationOrigin | null | undefined,
  pathOf: (original: { slug: string; uri?: string | null }) => string | null
): TranslationOrigin | null {
  if (post?.origin?.translationReviewed) return null
  const from = post?.origin?.translatedFrom?.[0]
  const locale = locales.find((l) => l === from)
  if (!locale || post?.language?.code === langCode(locale)) return null

  const original = post?.translations?.find(
    (t) => t.language?.code === langCode(locale)
  )
  return { locale, path: original ? pathOf(original) : null }
}

const articlePath = ({ slug }: { slug: string }) => `/blog/${slug}`

/**
 * The original of an automatically translated article. Null for an original,
 * for a translation that a person has reviewed, and when WordPress cannot
 * say: the article is worth showing without the note. Falls back to the
 * English article where getPostBySlug() does, to describe the text shown.
 */
export async function getTranslationOrigin(
  slug: string,
  locale: string
): Promise<TranslationOrigin | null> {
  try {
    const data = await wpQuery<{
      post: { translation: WPTranslationOrigin | null } | null
    }>(GET_TRANSLATION_ORIGIN, { slug, language: langCode(locale) })
    const translated = data.post?.translation
    if (!translated && locale !== 'en') return getTranslationOrigin(slug, 'en')
    return toTranslationOrigin(translated, articlePath)
  } catch (error) {
    console.error('Failed to fetch translation origin:', error)
    return null
  }
}

/** The same for a draft, by database id with draft auth. */
export async function getTranslationOriginPreview(
  id: number
): Promise<TranslationOrigin | null> {
  try {
    const data = await wpQuery<{ post: WPTranslationOrigin | null }>(
      GET_TRANSLATION_ORIGIN_BY_ID,
      { id: String(id) },
      { draft: true }
    )
    return toTranslationOrigin(data.post, articlePath)
  } catch (error) {
    console.error('Failed to fetch translation origin preview:', error)
    return null
  }
}

/** The same for a page, by the database id of the version being shown. */
export async function getPageTranslationOrigin(
  id: number,
  { draft = false } = {}
): Promise<TranslationOrigin | null> {
  try {
    const data = await wpQuery<{ page: WPTranslationOrigin | null }>(
      GET_PAGE_TRANSLATION_ORIGIN,
      { id: String(id) },
      { draft }
    )
    return toTranslationOrigin(data.page, ({ uri }) =>
      uri ? withoutLocalePrefix(uri) : null
    )
  } catch (error) {
    console.error('Failed to fetch page translation origin:', error)
    return null
  }
}

/**
 * Fetch a page by database id with draft auth, for preview rendering.
 * Returns the exact post being edited (no translation fallback) including
 * unpublished drafts. See lib/wordpress/preview.ts.
 */
export async function getPagePreview(id: number): Promise<WPPage | null> {
  try {
    const data = await wpQuery<{ page: WPPage | null }>(
      GET_PAGE_BY_ID,
      { id: String(id) },
      { draft: true }
    )
    return data.page ?? null
  } catch (error) {
    console.error('Failed to fetch page preview:', error)
    return null
  }
}

/**
 * Fetch a post by database id with draft auth, for preview rendering.
 * Returns the exact post being edited (no translation fallback) including
 * unpublished drafts. See lib/wordpress/preview.ts.
 */
export async function getPostPreview(id: number): Promise<WPPost | null> {
  try {
    const data = await wpQuery<{ post: WPPost | null }>(
      GET_POST_BY_ID,
      { id: String(id) },
      { draft: true }
    )
    return data.post ?? null
  } catch (error) {
    console.error('Failed to fetch post preview:', error)
    return null
  }
}

/**
 * Every article in this language, except those hidden from the blog and our
 * copies of articles on Substack. Null when WordPress cannot be read, so that
 * a list missing its articles is not taken for a short one.
 */
export async function getPosts(
  locale: string,
  options?: FetchOptions
): Promise<WPPost[] | null> {
  try {
    const posts = await wpQueryAllNodes(
      GET_POSTS,
      { language: langCode(locale) },
      (data: { posts: Connection<WPPost> }) => data.posts,
      options
    )
    return posts.filter(isListed)
  } catch (error) {
    console.error('Failed to fetch posts:', error)
    return null
  }
}

/**
 * The full text of every article in this language, as HTML, by slug: hidden
 * articles too, so look up only those from `getPosts`. Empty when the texts
 * cannot be read.
 */
export async function getPostContents(
  locale: string
): Promise<Map<string, string>> {
  try {
    const posts = await wpQueryAllNodes(
      GET_POST_CONTENTS,
      { language: langCode(locale) },
      (data: { posts: Connection<{ slug: string; content: string | null }> }) =>
        data.posts
    )
    return new Map(posts.map(({ slug, content }) => [slug, content ?? '']))
  } catch (error) {
    console.error('Failed to fetch post contents:', error)
    return new Map()
  }
}

/**
 * The name of every tag in this language, by its English slug. Empty when
 * they cannot be read.
 */
export async function getTagNames(
  locale: string
): Promise<Map<string, string>> {
  try {
    const tags = await wpQueryAllNodes(
      GET_TAGS,
      { language: langCode(locale) },
      (data: { tags: Connection<WPTag> }) => data.tags
    )
    return new Map(wpTags(tags).map(({ slug, name }) => [slug, name]))
  } catch (error) {
    console.error('Failed to fetch tags:', error)
    return new Map()
  }
}

/** An author's listed articles in this language; null when unreadable. */
export async function getPostsByAuthor(
  authorSlug: Nicename,
  locale: string,
  count: number = 50
): Promise<WPPost[] | null> {
  try {
    const data = await wpQuery<{ posts: { nodes: WPPost[] } }>(
      GET_POSTS_BY_AUTHOR,
      { authorName: authorSlug, language: langCode(locale), first: count }
    )
    return data.posts.nodes.filter(isListed)
  } catch (error) {
    console.error('Failed to fetch posts by author:', error)
    return null
  }
}

export async function getAuthorBySlug(
  slug: Nicename
): Promise<WPAuthor | null> {
  try {
    const data = await wpQuery<{ user: WPAuthor | null }>(GET_AUTHOR_BY_SLUG, {
      slug,
    })
    return data.user ?? null
  } catch (error) {
    console.error('Failed to fetch author:', error)
    return null
  }
}

export async function getAuthors(): Promise<WPAuthor[]> {
  try {
    const data = await wpQuery<{ users: { nodes: WPAuthor[] } }>(GET_AUTHORS)
    return data.users.nodes
  } catch (error) {
    console.error('Failed to fetch authors:', error)
    return []
  }
}

/** Users with a Substack handle; none when they cannot be read. */
export async function getSubstackAuthors(): Promise<WPSubstackAuthor[]> {
  try {
    const data = await wpQuery<{ substackAuthors: WPSubstackAuthor[] | null }>(
      GET_SUBSTACK_AUTHORS
    )
    return data.substackAuthors ?? []
  } catch (error) {
    console.error('Failed to fetch Substack authors:', error)
    return []
  }
}

/** Translated team_member behind an author, with English fallback. */
export async function getTeamMemberProfile(
  id: number,
  locale: string
): Promise<WPTeamMember | null> {
  try {
    const data = await wpQuery<{
      teamMember: { translation: WPTeamMember | null } | null
    }>(GET_TEAM_MEMBER_BY_ID, { id: String(id), language: langCode(locale) })

    const translated = data.teamMember?.translation ?? null
    if (translated) return translated

    if (locale !== 'en') {
      const fallback = await wpQuery<{
        teamMember: { translation: WPTeamMember | null } | null
      }>(GET_TEAM_MEMBER_BY_ID, { id: String(id), language: 'EN' })
      return fallback.teamMember?.translation ?? null
    }

    return null
  } catch (error) {
    console.error('Failed to fetch team member profile:', error)
    return null
  }
}

/**
 * Resolved, locale-aware author profile: the WP user merged with their linked
 * team_member (translated) when present. Returns null when the author does not
 * exist. Used by both the article about-the-author card and the author page.
 */
export async function getAuthorProfile(
  slug: Nicename,
  locale: string
): Promise<AuthorProfile | null> {
  const author = await getAuthorBySlug(slug)
  if (!author) return null

  const teamMemberId = linkedTeamMemberId(author)
  const teamMember = teamMemberId
    ? await getTeamMemberProfile(teamMemberId, locale)
    : null

  return resolveAuthorProfile(author, teamMember)
}

export async function getProjects(
  locale: string,
  options?: FetchOptions
): Promise<WPProject[]> {
  try {
    const data = await wpQuery<{
      projects: { nodes: WPProject[] }
    }>(GET_PROJECTS, { language: langCode(locale) }, options)

    return data.projects.nodes
  } catch (error) {
    console.error('Failed to fetch projects:', error)
    return []
  }
}

export async function getProject(
  slug: string,
  locale: string
): Promise<WPProject | null> {
  try {
    const data = await wpQuery<{
      project: { translation: WPProject | null } | null
    }>(GET_PROJECT_BY_SLUG, { slug, language: langCode(locale) })

    return data.project?.translation ?? null
  } catch (error) {
    console.error('Failed to fetch project:', error)
    return null
  }
}

export async function getAcademicCollaboration(
  slug: string,
  locale: string
): Promise<WPAcademicCollaboration | null> {
  try {
    const data = await wpQuery<{
      academicCollaboration: {
        translation: WPAcademicCollaboration | null
      } | null
    }>(GET_ACADEMIC_COLLABORATION_BY_SLUG, { slug, language: langCode(locale) })

    return data.academicCollaboration?.translation ?? null
  } catch (error) {
    console.error('Failed to fetch academic collaboration:', error)
    return null
  }
}

/**
 * Fetch a project by database id with draft auth, for preview rendering.
 * Returns the exact post being edited (no translation fallback) including
 * unpublished drafts. See lib/wordpress/preview.ts.
 */
export async function getProjectPreview(id: number): Promise<WPProject | null> {
  try {
    const data = await wpQuery<{ project: WPProject | null }>(
      GET_PROJECT_BY_ID,
      { id: String(id) },
      { draft: true }
    )
    return data.project ?? null
  } catch (error) {
    console.error('Failed to fetch project preview:', error)
    return null
  }
}

/**
 * Fetch an academic collaboration by database id with draft auth, for
 * preview rendering. Returns the exact post being edited (no translation
 * fallback) including unpublished drafts. See lib/wordpress/preview.ts.
 */
export async function getAcademicCollaborationPreview(
  id: number
): Promise<WPAcademicCollaboration | null> {
  try {
    const data = await wpQuery<{
      academicCollaboration: WPAcademicCollaboration | null
    }>(GET_ACADEMIC_COLLABORATION_BY_ID, { id: String(id) }, { draft: true })
    return data.academicCollaboration ?? null
  } catch (error) {
    console.error('Failed to fetch academic collaboration preview:', error)
    return null
  }
}

export interface WPSitemapPage {
  enUri: string
  // Each translation's actual prefix-less URI, keyed by lowercase locale code.
  // We can't derive these from enUri because Polylang (free) doesn't share
  // slugs across languages — every non-EN translation gets a "-N" collision
  // suffix (EN /about, IT /about-2, ES /about-3, FR /about-4, ...). The
  // sitemap loc and the hreflang alternates need these real slugs; deriving
  // from enUri would emit URLs that don't match WP's canonical.
  uriByLocale: Map<string, string>
  modified: string
  availableLocales: string[]
}

interface RawAllPagesNode {
  slug: string
  uri: string
  modifiedGmt: string
  translations?: { language: { code: string }; uri: string }[]
}

// Strip a leading Polylang /<locale> language directory from a page URI.
// Polylang prefixes non-default-language URIs (e.g. "/pt/governanca/…"); the
// sitemap stores prefix-less paths and re-adds the locale prefix itself, so
// leaving it in produces a doubled "/pt/pt/…" entry.
function stripLocalePrefix(uri: string, locale: string): string {
  const prefix = `/${locale}`
  if (uri === prefix || uri === `${prefix}/`) return '/'
  return uri.startsWith(`${prefix}/`) ? uri.slice(prefix.length) : uri
}

// WordPress emits URIs with a trailing slash ("/about/"), but Next.js's server
// canonical (with trailingSlash defaulting to false) is "/about" — so emitting
// the WP form into the sitemap produces a 308 redirect on every fetch. Strip
// the trailing slash here; keep "/" intact for the home page.
function stripTrailingSlash(uri: string): string {
  return uri.length > 1 && uri.endsWith('/') ? uri.replace(/\/+$/, '') : uri
}

// WPGraphQL returns *GmtDate fields as "YYYY-MM-DDTHH:MM:SS" with NO timezone
// designator. The sitemap spec (W3C Datetime) requires a TZ marker only when a
// time-of-day is present; without it, Google Search Console rejects the
// sitemap with "invalid date". The *Gmt variants are by definition UTC, so we
// append "Z" — but only when there is actually a time component (the "T"
// separator). A bare "YYYY-MM-DD" is itself a valid W3C Datetime; appending Z
// to it would produce the invalid "YYYY-MM-DDZ".
// Idempotent: a value that already ends with Z is left alone.
function toLastmodUtc(gmt: string): string {
  if (!gmt.includes('T')) return gmt
  if (gmt.endsWith('Z')) return gmt
  return `${gmt}Z`
}

export async function getAllPages(
  locale: string,
  options?: FetchOptions
): Promise<WPSitemapPage[]> {
  try {
    const data = await wpQuery<{
      pages: { nodes: RawAllPagesNode[] }
    }>(GET_ALL_PAGES, { language: langCode(locale) }, options)

    return data.pages.nodes.map((node) => {
      // Prefer the English translation's URI (Polylang serves the default
      // locale without a prefix). When a page has no English translation, fall
      // back to its own URI with the Polylang /<locale> prefix stripped, so the
      // sitemap route doesn't prepend a second locale segment (/pt/pt/…).
      const enTranslationUri = node.translations?.find(
        (t) => t.language.code === 'EN'
      )?.uri
      const rawEnUri =
        locale === 'en'
          ? node.uri
          : (enTranslationUri ?? stripLocalePrefix(node.uri, locale))
      const enUri = stripTrailingSlash(rawEnUri)
      // Build the per-locale URI map (prefix-LESS paths, ready to be fed to
      // buildUrl, which re-adds the locale prefix). Includes both this node's
      // own locale and every Polylang translation. Each entry preserves WP's
      // actual slug ("/about-2" for IT, "/about-3" for ES, …) so the sitemap
      // emits the URL Google will actually find indexed.
      const uriByLocale = new Map<string, string>()
      uriByLocale.set(
        locale,
        stripTrailingSlash(stripLocalePrefix(node.uri, locale))
      )
      for (const t of node.translations ?? []) {
        const tLocale = t.language.code.toLowerCase()
        uriByLocale.set(
          tLocale,
          stripTrailingSlash(stripLocalePrefix(t.uri, tLocale))
        )
      }
      const otherLocales =
        node.translations?.map((t) => t.language.code.toLowerCase()) ?? []
      const availableLocales = Array.from(new Set([locale, ...otherLocales]))
      return {
        enUri,
        uriByLocale,
        modified: toLastmodUtc(node.modifiedGmt),
        availableLocales,
      }
    })
  } catch (error) {
    console.error('Failed to fetch all pages:', error)
    return []
  }
}

export interface WPSitemapPost {
  slug: string
  modified: string
  translations: { code: string; slug: string }[]
}

interface RawSitemapPost {
  slug: string
  dateGmt: string
  modifiedGmt?: string | null
  postSettings: WPPost['postSettings']
  translations?: { language: { code: string }; slug: string }[]
}

export async function getPostsForSitemap(
  locale: string,
  options?: FetchOptions
): Promise<WPSitemapPost[]> {
  try {
    const data = await wpQuery<{
      posts: { nodes: RawSitemapPost[] }
    }>(GET_POSTS_FOR_SITEMAP, { language: langCode(locale) }, options)

    return data.posts.nodes.filter(isListed).map((p) => ({
      slug: p.slug,
      modified: toLastmodUtc(p.modifiedGmt ?? p.dateGmt),
      translations: listedTranslations(p),
    }))
  } catch (error) {
    console.error('Failed to fetch posts for sitemap:', error)
    return []
  }
}

export interface WPSitemapProject {
  slug: string
  modified: string
  translations: { code: string; slug: string }[]
}

interface RawSitemapProject {
  slug: string
  dateGmt: string
  modifiedGmt?: string | null
  translations?: { language: { code: string }; slug: string }[]
}

export async function getProjectsForSitemap(
  locale: string,
  options?: FetchOptions
): Promise<WPSitemapProject[]> {
  try {
    const data = await wpQuery<{
      projects: { nodes: RawSitemapProject[] }
    }>(GET_PROJECTS_FOR_SITEMAP, { language: langCode(locale) }, options)

    return data.projects.nodes.map((p) => ({
      slug: p.slug,
      modified: toLastmodUtc(p.modifiedGmt ?? p.dateGmt),
      translations: (p.translations ?? []).map((t) => ({
        code: t.language.code.toLowerCase(),
        slug: t.slug,
      })),
    }))
  } catch (error) {
    console.error('Failed to fetch projects for sitemap:', error)
    return []
  }
}

// Academic collaborations share the slug/modified/translations sitemap shape
// with projects (WPSitemapProject); the sitemap route renders them under the
// /academic-collaborations/ path prefix instead of /projects/.
export async function getAcademicCollaborationsForSitemap(
  locale: string,
  options?: FetchOptions
): Promise<WPSitemapProject[]> {
  try {
    const data = await wpQuery<{
      academicCollaborations: { nodes: RawSitemapProject[] }
    }>(
      GET_ACADEMIC_COLLABORATIONS_FOR_SITEMAP,
      { language: langCode(locale) },
      options
    )

    return data.academicCollaborations.nodes.map((c) => ({
      slug: c.slug,
      modified: toLastmodUtc(c.modifiedGmt ?? c.dateGmt),
      translations: (c.translations ?? []).map((t) => ({
        code: t.language.code.toLowerCase(),
        slug: t.slug,
      })),
    }))
  } catch (error) {
    console.error('Failed to fetch academic collaborations for sitemap:', error)
    return []
  }
}

export interface WPChildPage {
  title: string
  /** Localized child slug (already in the requested locale via the language filter). */
  slug: string
  modified: string
}

interface RawChildPage {
  title: string
  slug: string
  modified: string
}

export async function getChildPages(
  parentDatabaseId: number,
  locale: string,
  options?: FetchOptions
): Promise<WPChildPage[]> {
  try {
    const data = await wpQuery<{
      pages: { nodes: RawChildPage[] }
    }>(
      GET_CHILD_PAGES,
      { parentId: parentDatabaseId, language: langCode(locale) },
      options
    )

    // The query filters children by the requested language, so node.slug is
    // already the localized slug. Using it (with the localized parent path)
    // keeps TOC links same-language — emitting the EN slug here produced
    // cross-language URLs like /it/governance-2/research (GSC duplicates).
    return data.pages.nodes.map((node) => ({
      title: node.title,
      slug: node.slug,
      modified: node.modified,
    }))
  } catch (error) {
    console.error('Failed to fetch child pages:', error)
    return []
  }
}

export async function getSponsors(locale: string): Promise<WPSponsor[]> {
  try {
    const data = await wpQuery<{
      sponsors: { nodes: WPSponsor[] }
    }>(GET_SPONSORS, { language: langCode(locale) })

    return data.sponsors.nodes
  } catch (error) {
    console.error('Failed to fetch sponsors:', error)
    return []
  }
}

/**
 * Organizations that support the mission in ways other than donations,
 * shown on the homepage under the sponsors.
 */
export async function getPartners(locale: string): Promise<WPPartner[]> {
  try {
    const data = await wpQuery<{
      partners: { nodes: WPPartner[] }
    }>(GET_PARTNERS, { language: langCode(locale) })

    return data.partners.nodes
  } catch (error) {
    console.error('Failed to fetch partners:', error)
    return []
  }
}

/** A project offered in the donation designation picker. */
export interface DonatableProject {
  /** This language's slug: what the picker submits and is validated against. */
  slug: string
  /** This language's title, shown in the picker and the acknowledgment. */
  title: string
  /** The English post's slug: the stable key Stripe reports are grouped by. */
  canonicalSlug: string
  /** The English post's title, recorded so a gift still reads after a rename. */
  canonicalTitle: string
}

interface DonatableProjectFields {
  slug: string | null
  title: string | null
  projectFields: { projectAcceptsDonations: boolean | null } | null
}

interface DonatableProjectNode extends DonatableProjectFields {
  translation?: DonatableProjectFields | null
}

/**
 * The curated designation list. A project appears only when an editor has
 * ticked "Accepts Donations" on it, so dormant projects never become
 * fundraising destinations by default. The flag and the reporting slug are
 * read from the English post (falling back to this language's post when it
 * has no English translation), so ticking it once covers every language.
 */
export async function getDonatableProjects(
  locale: string,
  options: { signal?: AbortSignal } = {}
): Promise<DonatableProject[]> {
  try {
    const data = await wpQuery<{
      projects: { nodes: DonatableProjectNode[] }
    }>(
      GET_DONATABLE_PROJECTS,
      { language: langCode(locale) },
      // An abort (e.g. a timeout) rejects into the catch below: no list.
      options.signal ? { signal: options.signal } : {}
    )

    return data.projects.nodes.flatMap((node) => {
      const source = node.translation ?? node
      if (source.projectFields?.projectAcceptsDonations !== true) return []
      if (!node.slug) return []
      const title = node.title ?? node.slug
      return [
        {
          slug: node.slug,
          title,
          canonicalSlug: source.slug || node.slug,
          canonicalTitle: source.title || title,
        },
      ]
    })
  } catch (error) {
    console.error('Failed to fetch donatable projects:', error)
    return []
  }
}

interface LocalizedPathNode {
  uri: string | null
  translation: { uri: string | null } | null
}

/** "/it/community-2/" -> "/community-2" (locale prefix and slashes off). */
function stripLocale(uri: string, locale: string): string {
  const trimmed = uri.replace(/^\/+|\/+$/g, '')
  const segments = trimmed.split('/')
  if (segments[0] === locale) segments.shift()
  return `/${segments.join('/')}`
}

/**
 * How long the layout waits for the localized paths before rendering with
 * English links (which still reach the page, through the redirect).
 */
export const LOCALIZED_PATHS_TIMEOUT_MS = 3000

/**
 * English page path -> the same page's path in `locale`, without the locale
 * prefix (the locale-aware Link adds it): `{ '/community': '/community-2' }`.
 *
 * The header and footer link to English paths; in another language those
 * resolve only through the page route's canonical redirect, which costs a
 * round trip and renders an empty page body for a frame (a white flash).
 * The front page and pages whose path is the same in both languages are
 * left out, and so is everything when WordPress is unreachable or slower
 * than LOCALIZED_PATHS_TIMEOUT_MS: the redirect still works.
 */
export async function getLocalizedPagePaths(
  locale: string
): Promise<Record<string, string>> {
  return (await getLocalizedPagePathsOrNull(locale)) ?? {}
}

/**
 * Like getLocalizedPagePaths, but null when the lookup failed or timed out,
 * for a caller that must not mistake "unknown" for "same path in English":
 * a link whose query string the canonical redirect would drop.
 */
export async function getLocalizedPagePathsOrNull(
  locale: string
): Promise<Record<string, string> | null> {
  if (langCode(locale) === 'EN') return {}
  try {
    const data = await wpQuery<{ pages: { nodes: LocalizedPathNode[] } }>(
      GET_LOCALIZED_PAGE_PATHS,
      { language: langCode(locale) },
      // Every page's layout waits on this; a stalled WordPress must not
      // hold it. An abort rejects into the catch below.
      { signal: AbortSignal.timeout(LOCALIZED_PATHS_TIMEOUT_MS) }
    )
    const paths: Record<string, string> = {}
    for (const node of data.pages.nodes) {
      if (!node.uri || !node.translation?.uri) continue
      const english = stripLocale(node.uri, 'en')
      // The front page is served at the locale root whatever its slug.
      if (english === '/') continue
      const localized = stripLocale(node.translation.uri, locale)
      if (english !== localized) paths[english] = localized
    }
    return paths
  } catch (error) {
    console.error('Failed to fetch localized page paths:', error)
    return null
  }
}

// ─── Events ──────────────────────────────────────────────────────────

interface Connection<N> {
  nodes: N[]
  pageInfo?: { hasNextPage: boolean; endCursor: string | null } | null
}

/** Upper bound on pages fetched, so a cursor that never ends can't loop. */
const MAX_PAGES = 20

/**
 * Fetch every node of a cursor-paginated connection (the query sets how
 * many per page, 100 at most), following `pageInfo` until there is no next page, no
 * cursor, or MAX_PAGES pages have been read. `pick` returns the connection
 * from a page's data; the query must take an `$after` variable.
 */
async function wpQueryAllNodes<T, N>(
  query: string,
  variables: Record<string, unknown>,
  pick: (data: T) => Connection<N>,
  options?: FetchOptions
): Promise<N[]> {
  const nodes: N[] = []
  let after: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const vars = { ...variables, after }
    const data: T = options
      ? await wpQuery<T>(query, vars, options)
      : await wpQuery<T>(query, vars)
    const connection = pick(data)
    nodes.push(...connection.nodes)
    const next = connection.pageInfo
    if (!next?.hasNextPage || !next.endCursor) break
    after = next.endCursor
  }
  return nodes
}

/** Every event in the page language, as views; unusable events dropped. */
export async function getEvents(locale: string): Promise<EventView[]> {
  try {
    const lang = langCode(locale)
    const nodes = await wpQueryAllNodes(
      GET_EVENTS,
      { language: lang, lang },
      (data: { events: Connection<WPEventNode> }) => data.events
    )
    return nodes.map(toEventView).filter((e): e is EventView => e !== null)
  } catch (error) {
    console.error('Failed to fetch events:', error)
    return []
  }
}

export async function getEvent(
  slug: string,
  locale: string
): Promise<EventView | null> {
  try {
    const data = await wpQuery<{
      event: { translation: WPEventNode | null } | null
    }>(GET_EVENT_BY_SLUG, { slug, lang: langCode(locale) })
    const node = data.event?.translation
    return node ? toEventView(node) : null
  } catch (error) {
    console.error('Failed to fetch event:', error)
    return null
  }
}

/**
 * Fetch an event by database id with draft auth, for preview rendering.
 * `locale` (the preview route's language) resolves series and organizers.
 */
export async function getEventPreview(
  id: number,
  locale = 'en'
): Promise<EventView | null> {
  try {
    const data = await wpQuery<{ event: WPEventNode | null }>(
      GET_EVENT_BY_ID,
      { id: String(id), lang: langCode(locale) },
      { draft: true }
    )
    return data.event ? toEventView(data.event) : null
  } catch (error) {
    console.error('Failed to fetch event preview:', error)
    return null
  }
}

// A series lists the page-language events whose (English-sourced) series,
// resolved to the page language, is this series.
async function withSeriesEvents(
  node: WPEventSeriesNode,
  locale: string
): Promise<EventSeriesView> {
  const events = await getEvents(locale)
  return toEventSeriesView(
    node,
    events.filter((e) => e.series?.slug === node.slug)
  )
}

export async function getEventSeries(
  slug: string,
  locale: string
): Promise<EventSeriesView | null> {
  try {
    const data = await wpQuery<{
      eventSeries: { translation: WPEventSeriesNode | null } | null
    }>(GET_EVENT_SERIES_BY_SLUG, { slug, lang: langCode(locale) })
    const node = data.eventSeries?.translation
    return node ? await withSeriesEvents(node, locale) : null
  } catch (error) {
    console.error('Failed to fetch event series:', error)
    return null
  }
}

/** Fetch an event series by database id with draft auth, for preview. */
export async function getEventSeriesPreview(
  id: number,
  locale = 'en'
): Promise<EventSeriesView | null> {
  try {
    const data = await wpQuery<{ eventSeries: WPEventSeriesNode | null }>(
      GET_EVENT_SERIES_BY_ID,
      { id: String(id), lang: langCode(locale) },
      { draft: true }
    )
    return data.eventSeries
      ? await withSeriesEvents(data.eventSeries, locale)
      : null
  } catch (error) {
    console.error('Failed to fetch event series preview:', error)
    return null
  }
}

function toSitemapEntries(nodes: RawSitemapProject[]): WPSitemapProject[] {
  return nodes.map((n) => ({
    slug: n.slug,
    modified: toLastmodUtc(n.modifiedGmt ?? n.dateGmt),
    translations: (n.translations ?? []).map((t) => ({
      code: t.language.code.toLowerCase(),
      slug: t.slug,
    })),
  }))
}

// Same shape as getAcademicCollaborationsForSitemap; the sitemap route
// renders these under /events/ and /events/series/.
export async function getEventsForSitemap(
  locale: string,
  options?: FetchOptions
): Promise<WPSitemapProject[]> {
  try {
    const nodes = await wpQueryAllNodes(
      GET_EVENTS_FOR_SITEMAP,
      { language: langCode(locale) },
      (data: { events: Connection<RawSitemapProject> }) => data.events,
      options
    )
    return toSitemapEntries(nodes)
  } catch (error) {
    console.error('Failed to fetch events for sitemap:', error)
    return []
  }
}

export async function getEventSeriesForSitemap(
  locale: string,
  options?: FetchOptions
): Promise<WPSitemapProject[]> {
  try {
    const nodes = await wpQueryAllNodes(
      GET_EVENT_SERIES_FOR_SITEMAP,
      { language: langCode(locale) },
      (data: { eventSeriesItems: Connection<RawSitemapProject> }) =>
        data.eventSeriesItems,
      options
    )
    return toSitemapEntries(nodes)
  } catch (error) {
    console.error('Failed to fetch event series for sitemap:', error)
    return []
  }
}
