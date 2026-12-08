import { describe, expect, it } from 'vitest'

import { canonicalAbsoluteUrl, canonicalRedirectPath } from './canonical'

describe('canonicalRedirectPath', () => {
  it('returns null when the default-locale home is already canonical', () => {
    expect(canonicalRedirectPath('en', undefined, '/')).toBeNull()
  })

  it('returns null when a non-default-locale home is already canonical', () => {
    expect(canonicalRedirectPath('it', undefined, '/it/')).toBeNull()
  })

  it('returns null when a deep localized path matches the page uri', () => {
    expect(
      canonicalRedirectPath(
        'it',
        ['governance-2', 'governanza-del-progetto'],
        '/it/governance-2/governanza-del-progetto/'
      )
    ).toBeNull()
  })

  it('redirects a wrong-slug request to the real localized uri', () => {
    // /it/about resolves to the IT about page whose real slug is about-2.
    expect(canonicalRedirectPath('it', ['about'], '/it/about-2/')).toBe(
      '/it/about-2'
    )
  })

  it('redirects a cross-language leaf-slug request to the localized uri', () => {
    // /it/governance-2/research serves IT "ricerca" content.
    expect(
      canonicalRedirectPath(
        'it',
        ['governance-2', 'research'],
        '/it/governance-2/ricerca/'
      )
    ).toBe('/it/governance-2/ricerca')
  })

  it('does not redirect an English-fallback request', () => {
    // /it/about/bylaws has no IT translation and falls back to EN content,
    // whose uri carries no locale prefix. Redirecting to /about/bylaws
    // loops: next-intl sends an unprefixed path back to /it/… for a visitor
    // whose NEXT_LOCALE cookie or Accept-Language is Italian. The page is
    // rendered in place; its canonical link points at the English URL.
    expect(
      canonicalRedirectPath('it', ['about', 'bylaws'], '/about/bylaws/')
    ).toBeNull()
    expect(canonicalRedirectPath('de', ['some-page'], '/some-page/')).toBeNull()
  })

  it('still redirects an English request to the English canonical', () => {
    expect(canonicalRedirectPath('en', ['bylaws'], '/about/bylaws/')).toBe(
      '/about/bylaws'
    )
  })

  it('still redirects to a localized uri of another non-default language', () => {
    // Prefixed targets cannot loop; only unprefixed (English) ones can.
    expect(
      canonicalRedirectPath('it', ['manifest'], '/de/about-6/manifest/')
    ).toBe('/de/about-6/manifest')
  })

  it('returns null when the page uri is missing', () => {
    expect(canonicalRedirectPath('it', ['about'], null)).toBeNull()
    expect(canonicalRedirectPath('it', ['about'], undefined)).toBeNull()
  })
})

describe('canonicalAbsoluteUrl', () => {
  it('builds an absolute url from a localized page uri', () => {
    expect(
      canonicalAbsoluteUrl('https://catholicdigitalcommons.org', '/it/about-2/')
    ).toBe('https://catholicdigitalcommons.org/it/about-2')
  })

  it('builds the home url from a root uri', () => {
    expect(
      canonicalAbsoluteUrl('https://catholicdigitalcommons.org', '/')
    ).toBe('https://catholicdigitalcommons.org/')
  })

  it('does not double the slash when siteUrl has a trailing slash', () => {
    expect(
      canonicalAbsoluteUrl(
        'https://catholicdigitalcommons.org/',
        '/it/about-2/'
      )
    ).toBe('https://catholicdigitalcommons.org/it/about-2')
  })
})
