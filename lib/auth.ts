import NextAuth, { type DefaultSession } from 'next-auth'
import Zitadel from 'next-auth/providers/zitadel'
import { needsRefresh, refreshAccessToken } from '@/lib/auth-refresh'

// Plesk Passenger surfaces the bind address (0.0.0.0:3000) to Next.js
// standalone instead of the public hostname, so Auth.js's redirect_uri
// construction — even with trustHost: true — produces
// https://0.0.0.0:3000/api/auth/callback/zitadel, which Zitadel
// rejects with "invalid_request: requested redirect_uri is missing in
// the client configuration". The canonical fix per Auth.js v5 is to set
// AUTH_URL to the public origin. We already configure NEXT_PUBLIC_SITE_URL
// per environment (prod / staging / dev) at build time + runtime via Plesk's
// app env, so promote it to AUTH_URL when AUTH_URL itself isn't set.
// See `project_plesk_passenger_port_leak` memory + proxy.ts for the
// sibling fix that normalizes redirect-Location leaks the same way.
if (!process.env.AUTH_URL && process.env.NEXT_PUBLIC_SITE_URL) {
  process.env.AUTH_URL = process.env.NEXT_PUBLIC_SITE_URL
}

// Augment NextAuth's session/JWT types with the claims we surface.
// Kept inline (rather than in a separate .d.ts) so this file is the
// single source of truth for the shape we expose to consumers.
declare module 'next-auth' {
  interface Session {
    accessToken?: string
    error?: 'RefreshAccessTokenError'
    // When this session was established (ms since the epoch); see the JWT.
    signedInAt?: number
    user?: {
      roles?: string[]
      locale?: string
    } & DefaultSession['user']
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    accessToken?: string
    refreshToken?: string
    // The OIDC id_token from initial sign-in. Required as id_token_hint
    // on Zitadel's RP-initiated logout endpoint so the upstream session
    // is terminated alongside our local cookie (otherwise the next
    // sign-in silently reuses the Zitadel SSO session and the user
    // can't switch accounts). Not refreshed — Zitadel issues a fresh
    // id_token on each sign-in, the original is enough for end_session.
    idToken?: string
    expiresAt?: number
    roles?: string[]
    locale?: string
    error?: 'RefreshAccessTokenError'
    // When the member signed in (ms since the epoch). Set on initial
    // sign-in only and kept across refreshes, so that a browser can tell a
    // session newer than its last sign-out from one left open before it
    // (see refreshPushSubscription in lib/push-client.ts).
    signedInAt?: number
  }
}

const ZITADEL_ROLES_CLAIM = 'urn:zitadel:iam:org:project:roles'

// Zitadel-supported scope that restricts authentication AND new-user
// registration to a single Organization within the instance. Without it,
// the umbrella Zitadel happily authorizes any instance-wide user against
// cdcf-website's client_id — and registration drops new users into the
// instance's default Org (typically the bootstrap ZITADEL Org), not the
// CDCF Org. Setting AUTH_ZITADEL_ORG_ID to the CDCF Org ID (see the
// cdcf-infra handoff doc) makes Zitadel: route registrations into the
// CDCF Org, reject login attempts from sibling-property Org users and
// from the umbrella IAM admin. Reference: Zitadel docs, "Restrict Login
// to a single Organization".
//
// If unset, behavior falls back to instance-wide auth (the original
// PR #172 behaviour) so a misconfigured deploy still works for CDCF Org
// users — it just doesn't enforce the cross-Org isolation.
function buildOrgScope(): string {
  const orgId = process.env.AUTH_ZITADEL_ORG_ID
  if (typeof orgId !== 'string' || orgId === '') return ''
  return ` urn:zitadel:iam:org:id:${orgId}`
}

function extractRoles(claim: unknown): string[] {
  // Zitadel emits the project-roles claim as
  //   { "<roleKey>": { "<orgId>": "<orgName>" }, ... }
  // We only need the role keys for our authorization checks.
  if (!claim || typeof claim !== 'object') return []
  return Object.keys(claim as Record<string, unknown>)
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Zitadel({
      clientId: process.env.AUTH_ZITADEL_ID,
      clientSecret: process.env.AUTH_ZITADEL_SECRET,
      issuer: process.env.AUTH_ZITADEL_ISSUER,
      authorization: {
        params: {
          // offline_access → refresh token; the project:roles scope
          // makes Zitadel include the role claim in the id_token; the
          // org:id scope (when AUTH_ZITADEL_ORG_ID is set) restricts
          // auth + registration to the CDCF Org — see buildOrgScope.
          scope:
            `openid profile email offline_access ${ZITADEL_ROLES_CLAIM}` +
            buildOrgScope(),
          // Force the Zitadel account chooser on every sign-in so an
          // active SSO session for a sibling property (LitCal/OntoKit/
          // BibleGet) or the umbrella IAM admin doesn't silently pass
          // through to cdcf-website. The user must actively pick which
          // account they want to sign in as. Pairs with the RP-initiated
          // logout route — together they keep account switching usable.
          prompt: 'select_account',
        },
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, profile }) {
      // Initial sign-in: capture access/refresh/expiry and one-time
      // claims (roles + locale). Subsequent calls only have `token`.
      if (account) {
        token.accessToken = account.access_token
        token.refreshToken = account.refresh_token
        token.idToken = account.id_token
        token.expiresAt = account.expires_at
        token.signedInAt = Date.now()
      }
      if (profile) {
        token.roles = extractRoles(profile[ZITADEL_ROLES_CLAIM])
        if (typeof profile.locale === 'string') {
          token.locale = profile.locale
        }
      }
      // Still valid, outside the renewal margin → return as-is.
      if (!needsRefresh(token)) {
        return token
      }
      // Expired → attempt refresh. A rejected refresh token ends the
      // session (null); a transient failure keeps it with an error flag
      // so the next request retries. See refreshAccessToken.
      return refreshAccessToken(token)
    },
    async session({ session, token }) {
      session.accessToken = token.accessToken
      session.error = token.error
      session.signedInAt = token.signedInAt
      if (session.user) {
        session.user.roles = token.roles ?? []
        session.user.locale = token.locale
      }
      return session
    },
  },
  session: { strategy: 'jwt' },
  // Plesk's Passenger sets Host correctly but trustHost defaults vary
  // by deploy target; force trust so Auth.js doesn't reject prod URLs.
  trustHost: true,
})
