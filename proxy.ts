import createMiddleware from 'next-intl/middleware'
import { getToken } from 'next-auth/jwt'
import { NextRequest, NextResponse } from 'next/server'
import { isArticlePath } from './lib/article-address'
import { handlers } from './lib/auth'
import { normalizeRedirectLocation } from './lib/normalize-redirect'
import { refreshSessionCookies } from './lib/session-refresh'
import { routing } from './src/i18n/routing'

// Hosts that ARE allowed to be indexed by search engines. Anything else
// (staging, preview deploys, raw IPs, one-off subdomains) gets a
// noindex/nofollow X-Robots-Tag so it can't leak into search results.
//
// Hardcoded — NOT derived from NEXT_PUBLIC_SITE_URL. The two are
// different concepts:
//   - NEXT_PUBLIC_SITE_URL = "what URL THIS deployment thinks it is"
//     (different per environment: prod vs staging)
//   - INDEXABLE_HOSTS      = "what URLs search engines should index"
//     (always the production hostname, regardless of where the
//     build is running)
// Mixing the two means the staging build adds itself to the
// indexable list — the opposite of intent.
//
// If the canonical hostname ever changes, update this list. There is
// no runtime override on purpose; environment-derived behavior here
// would re-introduce the bug above.
const INDEXABLE_HOSTS = new Set<string>([
  'catholicdigitalcommons.org',
  'www.catholicdigitalcommons.org',
])
const intlProxy = createMiddleware(routing)

// Paths excluded from next-intl locale routing. Mirrors the original
// proxy.ts matcher exclusions, hoisted so we can branch on it in code
// (we want noindex on a wider set of paths than locale routing).
//
// Each path-segment literal must be followed by `/` or end-of-string so
// `/apiary`, `/wp-jsonary`, etc. are NOT excluded. Filename literals
// must match exactly (anchor to end). The trailing `.*\..*` catches any
// remaining asset-like path that contains a dot.
const INTL_EXCLUDE =
  /^\/(?:(?:api|_next|wp-admin|wp-login|wp-json|graphql|wp-content)(?:\/|$)|favicon\.ico$|logo\.svg$|.*\..*)/

// Auth.js's own routes manage the session cookie themselves, and asset
// requests (anything with a dot) render nothing that reads the session.
const SKIP_SESSION_RENEWAL = /^\/api\/auth(?:\/|$)|\./

const sessionDeps = {
  readToken: async (
    headers: Headers,
    cookie: { name: string; secure: boolean }
  ) => {
    try {
      return await getToken({
        req: { headers },
        secret: process.env.AUTH_SECRET ?? '',
        secureCookie: cookie.secure,
        cookieName: cookie.name,
      })
    } catch {
      return null
    }
  },
  fetchSession: (headers: Headers, url: string) =>
    handlers.GET(
      new NextRequest(new URL('/api/auth/session', url), { headers })
    ),
}

/** Renew an expiring session; see lib/session-refresh.ts. */
async function renewSession(request: NextRequest) {
  if (SKIP_SESSION_RENEWAL.test(request.nextUrl.pathname)) {
    return null
  }
  try {
    return await refreshSessionCookies(request, {
      readToken: sessionDeps.readToken,
      fetchSession: (headers) => sessionDeps.fetchSession(headers, request.url),
    })
  } catch (err) {
    // Never fail the page over this: auth() still refreshes on its own.
    console.error('[auth] session renewal failed:', err)
    return null
  }
}

export async function proxy(incoming: NextRequest) {
  // A renewed session reaches the page through the rewritten Cookie
  // header, and the browser through the Set-Cookie headers added below.
  const renewed = await renewSession(incoming)
  let request = incoming
  if (renewed) {
    const headers = new Headers(incoming.headers)
    headers.set('cookie', renewed.cookieHeader)
    // URL and headers only: next-intl reads nothing else, and copying the
    // incoming request would take the body of a POST (Server Actions,
    // forms) away from the route it is meant for. Next forwards the
    // original body itself.
    request = new NextRequest(incoming.url, {
      method: incoming.method,
      headers,
    })
  }

  // Run next-intl only for routes it owns; pass-through otherwise.
  const response = INTL_EXCLUDE.test(request.nextUrl.pathname)
    ? NextResponse.next(
        renewed ? { request: { headers: request.headers } } : undefined
      )
    : intlProxy(request)
  for (const cookie of renewed?.setCookies ?? []) {
    response.headers.append('set-cookie', cookie)
  }

  // next-intl lists the page in every language under the same slug, but an
  // article's slug differs by language; the sitemap has the right addresses.
  if (isArticlePath(request.nextUrl.pathname)) {
    response.headers.delete('link')
  }

  // Fix Location header when next-intl produces a locale redirect. The
  // 307 target leaks the Next standalone bind address/port (0.0.0.0:3000)
  // because Next runs with trustHostHeader: false behind Plesk's Passenger
  // proxy; rebuild its authority from the clean public Host header. See
  // normalizeRedirectLocation for the full rationale and the URL-setter
  // caveat that makes this non-trivial.
  const hostHeader = (request.headers.get('host') ?? '').toLowerCase()
  const fixedLocation = normalizeRedirectLocation(
    response.headers.get('location'),
    hostHeader
  )
  if (fixedLocation) {
    response.headers.set('location', fixedLocation)
  }

  // Apply noindex on any non-production host (staging, preview deploys,
  // raw IPs). Applied after intl middleware so robots.txt and sitemap on
  // staging also carry the header.
  //
  // We read the Host header rather than request.nextUrl.hostname because
  // Next.js runs with `trustHostHeader: false` behind Plesk's reverse
  // proxy; nextUrl.hostname falls back to the bind address (localhost)
  // and would noindex production. The Host header is what nginx actually
  // forwards via `proxy_set_header Host $host` and is the only reliable
  // source of the incoming hostname in this topology.
  const hostHostname = hostHeader.split(':')[0]
  if (hostHostname && !INDEXABLE_HOSTS.has(hostHostname)) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }

  return response
}

// Broad matcher so the noindex header reaches API routes, robots.txt and
// sitemap responses on staging too. Only Next.js internal static assets
// are excluded.
export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
}
