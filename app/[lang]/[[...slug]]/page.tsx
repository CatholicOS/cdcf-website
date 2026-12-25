import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import {
  getPage,
  getPagePreview,
  getPageTranslationOrigin,
  getPostBySlug,
  getProjects,
  getSponsors,
  getPartners,
  getChildPages,
  getDonatableProjects,
  getEvents,
} from '@/lib/wordpress/api'
import { canonicalAbsoluteUrl, canonicalRedirectPath } from '@/lib/canonical'
import { activePreviewId } from '@/lib/wordpress/preview'
import PageRenderer, {
  TEXT_TEMPLATES,
} from '@/components/sections/PageRenderer'
import { getBlogEntries } from '@/lib/blog-list'

interface PageProps {
  params: Promise<{ lang: string; slug?: string[] }>
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://catholicdigitalcommons.org'

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { lang, slug } = await params
  const pageSlug = slug?.join('/') || '/'

  // In preview, describe the draft (addressed by id), like the page body.
  const previewId = await activePreviewId('page', pageSlug)
  const page = previewId
    ? await getPagePreview(previewId)
    : await getPage(pageSlug, lang)
  if (!page?.title) {
    return {}
  }
  // A draft has no public URL, so no canonical.
  if (previewId) {
    return { title: page.title }
  }

  return {
    title: page.title,
    alternates: {
      // Canonical = the page's real Polylang uri, NOT the requested URL.
      // WPGraphQL resolves a page by leaf slug regardless of language, so a
      // request like /it/about (or /it/governance-2/research) renders the IT
      // page whose true URL is /it/about-2 (or /it/governance-2/ricerca).
      // Pointing canonical at page.uri tells Google the one true URL; the
      // catch-all also 308-redirects non-canonical requests there.
      canonical: canonicalAbsoluteUrl(SITE_URL, page.uri),
    },
  }
}

export default async function CatchAllPage({ params }: PageProps) {
  const { lang, slug } = await params
  setRequestLocale(lang)

  const pageSlug = slug?.join('/') || '/'

  // In a preview session for a page, render the draft by id; otherwise fall
  // through to the normal published lookup. Match on type strictly — post,
  // project and acad_collab previews have their own routes, and a numeric
  // slug like /1593 would otherwise match a CPT preview by id here.
  const previewId = await activePreviewId('page', pageSlug)
  const usePreview = previewId !== null

  const page = previewId
    ? await getPagePreview(previewId)
    : await getPage(pageSlug, lang)

  if (!page) {
    notFound()
  }

  // WPGraphQL resolves a page by leaf slug regardless of language, so a
  // cross-language URL (e.g. /it/about, /it/governance-2/research, or the
  // English-fallback /it/<en-only-slug>) renders content whose true URL is
  // page.uri. Those duplicates are what GSC flags as "duplicate, no
  // user-selected canonical". 308-redirect to the one canonical URL.
  // Skipped in preview (drafts have no public uri and are looked up by id).
  if (!usePreview) {
    const redirectTo = canonicalRedirectPath(lang, slug, page.uri)
    if (redirectTo) {
      permanentRedirect(redirectTo)
    }
  }

  const template = page.template?.templateName || 'Default'
  const isLogoSymbolism = slug?.at(-1) === 'logo-symbolism'

  // Fetch additional data based on template
  const [
    blogList,
    projects,
    sponsors,
    partners,
    fishExplanation,
    childPages,
    donatableProjects,
    events,
    origin,
  ] = await Promise.all([
    template === 'Blog' ? getBlogEntries(lang) : Promise.resolve(null),
    template === 'Projects' ? getProjects(lang) : Promise.resolve([]),
    template === 'Home' ? getSponsors(lang) : Promise.resolve([]),
    template === 'Home' ? getPartners(lang) : Promise.resolve([]),
    isLogoSymbolism
      ? getPostBySlug('symbolism-of-24', lang)
      : Promise.resolve(null),
    template === 'Governance TOC'
      ? getChildPages(page.databaseId, lang)
      : Promise.resolve([]),
    template === 'Donate' ? getDonatableProjects(lang) : Promise.resolve([]),
    template === 'Home' || template === 'Blog' || template === 'Events'
      ? getEvents(lang)
      : Promise.resolve([]),
    TEXT_TEMPLATES.includes(template)
      ? getPageTranslationOrigin(page.databaseId, { draft: usePreview })
      : Promise.resolve(null),
  ])

  return (
    <PageRenderer
      page={page}
      blogEntries={blogList?.entries}
      blogUnavailable={blogList?.unavailable}
      projects={projects}
      sponsors={sponsors}
      partners={partners}
      isLogoSymbolism={isLogoSymbolism}
      fishExplanationHtml={fishExplanation?.content ?? undefined}
      childPages={childPages}
      parentPath={pageSlug}
      donatableProjects={donatableProjects}
      locale={lang}
      events={events}
      origin={origin}
    />
  )
}
