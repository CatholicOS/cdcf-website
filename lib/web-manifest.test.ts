import { describe, expect, it } from 'vitest'

import { buildWebManifest } from './web-manifest'

describe('buildWebManifest', () => {
  it('names the production app and pins its identity and start page', () => {
    const m = buildWebManifest('https://catholicdigitalcommons.org')
    expect(m.name).toBe('Catholic Digital Commons Foundation')
    expect(m.short_name).toBe('CDCF')
    expect(m).toMatchObject({
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    })
  })

  it('labels the staging app so the two cannot be confused', () => {
    const m = buildWebManifest('https://staging.catholicdigitalcommons.org')
    expect(m.name).toBe('Catholic Digital Commons Foundation (Staging)')
    expect(m.short_name).toBe('CDCF Staging')
  })

  it('treats a missing or unparsable site URL as production', () => {
    expect(buildWebManifest(undefined).short_name).toBe('CDCF')
    expect(buildWebManifest('not a url').short_name).toBe('CDCF')
  })
})
