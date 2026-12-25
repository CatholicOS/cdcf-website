import { cookies, draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'
import { secretMatches } from '@/lib/secret'
import {
  PREVIEW_COOKIE,
  PREVIEW_MAX_AGE,
  serializePreviewCookie,
} from '@/lib/wordpress/preview'
import { locales } from '@/src/i18n/routing'

// Post types with a by-id preview route on the frontend, mapped to the
// route base the numeric id segment is appended to (empty for the page
// catch-all). Mirrors the theme's CDCF_FRONTEND_PREVIEWABLE_TYPES allowlist,
// which only rewrites preview/View links for these types.
const PREVIEW_ROUTE_BASE: Record<string, string> = {
  post: '/blog',
  page: '',
  project: '/projects',
  acad_collab: '/academic-collaborations',
  event: '/events',
  event_series: '/events/series',
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const secret = searchParams.get('secret')
  const id = searchParams.get('id')
  const type = searchParams.get('type') || 'post'
  const slug = searchParams.get('slug') || ''
  const langParam = searchParams.get('lang') || 'en'

  // Fail closed when the secret is unset/empty: a bare `?secret=` must never
  // match a misconfigured deployment and switch on draft mode.
  if (!secretMatches(secret, process.env.WP_PREVIEW_SECRET)) {
    return new Response('Invalid token', { status: 401 })
  }

  const postId = Number(id)
  if (!id || !Number.isInteger(postId) || postId <= 0) {
    return new Response('Invalid or missing post id', { status: 400 })
  }

  if (!Object.hasOwn(PREVIEW_ROUTE_BASE, type)) {
    return new Response('Unsupported post type', { status: 400 })
  }

  // The redirect path uses postId (below), not slug — so this is no longer an
  // open-redirect guard on the path. The slug is still stored in the preview
  // cookie and later compared by the page routes (previewMatchesSlug), so
  // reject absolute/protocol-relative-looking values to keep the cookie value
  // clean and prevent a crafted slug from being persisted into preview state.
  if (/^\/|\/\/|\\|:/.test(slug)) {
    return new Response('Invalid slug', { status: 400 })
  }

  // Normalize the locale to a known one so the path prefix can't be spoofed.
  const lang = (locales as readonly string[]).includes(langParam)
    ? langParam
    : 'en'

  const draft = await draftMode()
  draft.enable()

  // Carry the target so the page routes can fetch it by id and scope preview
  // rendering to this post only (draft mode otherwise affects every route).
  ;(await cookies()).set(
    PREVIEW_COOKIE,
    serializePreviewCookie({ id: postId, type, slug }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: PREVIEW_MAX_AGE, // 1h; bounds an orphaned preview target if exit isn't hit
    }
  )

  // Address the preview target by its database id, not its slug. The editor
  // can hand us a stale slug — e.g. after a slug change the block editor hasn't
  // refreshed, or for a never-published draft with no slug yet — which would
  // 404 against the published-slug lookup. The id is stable and the page routes
  // match it directly via previewMatchesSlug(), so id-based segments make
  // preview immune to slug drift.
  const segment = String(postId)
  const prefix = lang && lang !== 'en' ? `/${lang}` : ''
  const path = `${prefix}${PREVIEW_ROUTE_BASE[type]}/${segment}`

  redirect(path)
}
