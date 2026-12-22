import { beforeAll, describe, expect, it, vi } from 'vitest'

type Callbacks = {
  jwt: (args: Record<string, unknown>) => Promise<Record<string, unknown>>
  session: (args: Record<string, unknown>) => Promise<Record<string, unknown>>
}
let callbacks: Callbacks

vi.mock('next-auth', () => ({
  default: (config: { callbacks: Callbacks }) => {
    callbacks = config.callbacks
    return { handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
  },
}))
vi.mock('next-auth/providers/zitadel', () => ({ default: () => ({}) }))

beforeAll(async () => {
  await import('./auth')
})

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600

describe('the sign-in time', () => {
  it('is set on initial sign-in and kept on later calls', async () => {
    const before = Date.now()
    const first = await callbacks.jwt({
      token: {},
      account: { access_token: 'a', expires_at: inAnHour() },
    })
    expect(first.signedInAt).toBeGreaterThanOrEqual(before)
    expect(first.signedInAt).toBeLessThanOrEqual(Date.now())
    const later = await callbacks.jwt({ token: { ...first } })
    expect(later.signedInAt).toBe(first.signedInAt)
  })

  it('is kept when the access token is refreshed', async () => {
    vi.stubEnv('AUTH_ZITADEL_ISSUER', 'https://auth.example')
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              access_token: 'b',
              refresh_token: 'r2',
              expires_in: 3600,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
      )
    )
    try {
      const refreshed = await callbacks.jwt({
        token: { signedInAt: 123, refreshToken: 'r', expiresAt: 0 },
      })
      expect(refreshed?.signedInAt).toBe(123)
    } finally {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    }
  })

  it('is exposed on the session', async () => {
    const session = await callbacks.session({
      session: { user: { name: 'A' }, expires: '' },
      token: { signedInAt: 123 },
    })
    expect(session.signedInAt).toBe(123)
  })
})
