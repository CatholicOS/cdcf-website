import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./client', () => ({
  wpQuery: vi.fn(),
}))

import { wpQuery } from './client'
import {
  getAcademicCollaboration,
  getAcademicCollaborationPreview,
  getAllPages,
  getChildPages,
  getPage,
  getPostBySlug,
  getPosts,
  getAcademicCollaborationsForSitemap,
  getPostsByAuthor,
  getPostsForSitemap,
  getProject,
  getProjectPreview,
  getProjects,
  getProjectsForSitemap,
  getSponsors,
  getPostContents,
  getTagNames,
  getPartners,
  getTranslationOrigin,
  getTranslationOriginPreview,
  getPageTranslationOrigin,
} from './api'
import type { Nicename } from './types'
import {
  GET_POST_BY_SLUG,
  GET_POST_CONTENTS,
  GET_POSTS,
  GET_POSTS_BY_AUTHOR,
  GET_TAGS,
} from './queries'

const wpQueryMock = vi.mocked(wpQuery)

beforeEach(() => {
  wpQueryMock.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('locale → language code mapping', () => {
  it.each([
    ['en', 'EN'],
    ['it', 'IT'],
    ['es', 'ES'],
    ['fr', 'FR'],
    ['pt', 'PT'],
    ['de', 'DE'],
  ])('passes %s as %s to GraphQL', async (locale, expectedCode) => {
    wpQueryMock.mockResolvedValueOnce({ page: { translation: null } })

    await getPage('about', locale)

    const variables = wpQueryMock.mock.calls[0][1] as { language: string }
    expect(variables.language).toBe(expectedCode)
  })

  it('falls back to EN for an unknown locale', async () => {
    wpQueryMock.mockResolvedValueOnce({ page: { translation: null } })

    await getPage('about', 'jp')

    const variables = wpQueryMock.mock.calls[0][1] as { language: string }
    expect(variables.language).toBe('EN')
  })

  it('passes the slug as a leading-slash URI, except for the root', async () => {
    wpQueryMock.mockResolvedValue({ page: { translation: null } })

    await getPage('about', 'en')
    expect((wpQueryMock.mock.calls[0][1] as { slug: string }).slug).toBe(
      '/about'
    )

    await getPage('/', 'en')
    expect((wpQueryMock.mock.calls[1][1] as { slug: string }).slug).toBe('/')
  })
})

describe('getPage', () => {
  it('returns the localised page when present', async () => {
    const page = { databaseId: 1, title: 'Chi siamo' }
    wpQueryMock.mockResolvedValueOnce({ page: { translation: page } })

    await expect(getPage('about', 'it')).resolves.toEqual(page)
    expect(wpQueryMock).toHaveBeenCalledOnce()
  })

  it('falls back to the EN page when the locale translation is missing', async () => {
    wpQueryMock
      .mockResolvedValueOnce({ page: { translation: null } })
      .mockResolvedValueOnce({
        page: { translation: { databaseId: 2, title: 'About' } },
      })

    const result = await getPage('about', 'it')

    expect(result).toEqual({ databaseId: 2, title: 'About' })
    expect(wpQueryMock).toHaveBeenCalledTimes(2)
    expect(
      (wpQueryMock.mock.calls[1][1] as { language: string }).language
    ).toBe('EN')
  })

  it('does not double-fetch when locale is already EN and translation is null', async () => {
    wpQueryMock.mockResolvedValueOnce({ page: { translation: null } })

    await expect(getPage('about', 'en')).resolves.toBeNull()
    expect(wpQueryMock).toHaveBeenCalledOnce()
  })

  it('returns null and swallows the error if wpQuery throws', async () => {
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('GraphQL down'))

    await expect(getPage('about', 'en')).resolves.toBeNull()
    expect(errorSpy).toHaveBeenCalled()
  })
})

describe('getPostBySlug EN-fallback', () => {
  it('returns the localised post when present and does not refetch', async () => {
    const post = { databaseId: 7, title: 'Post IT' }
    wpQueryMock.mockResolvedValueOnce({ post: { translation: post } })

    await expect(getPostBySlug('p', 'it')).resolves.toEqual(post)
    expect(wpQueryMock).toHaveBeenCalledOnce()
  })

  it('falls back to EN when the locale version is missing', async () => {
    wpQueryMock
      .mockResolvedValueOnce({ post: { translation: null } })
      .mockResolvedValueOnce({
        post: { translation: { databaseId: 8, title: 'Post EN' } },
      })

    await expect(getPostBySlug('p', 'fr')).resolves.toEqual({
      databaseId: 8,
      title: 'Post EN',
    })
    expect(wpQueryMock).toHaveBeenCalledTimes(2)
  })
})

describe('getAllPages mapping', () => {
  it('builds enUri + availableLocales for a non-EN locale', async () => {
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            uri: '/it/chi-siamo/',
            modifiedGmt: '2026-05-01T00:00:00',
            translations: [
              { language: { code: 'EN' }, uri: '/about/' },
              { language: { code: 'FR' }, uri: '/fr/a-propos/' },
            ],
          },
        ],
      },
    })

    const [page] = await getAllPages('it')

    expect(page.enUri).toBe('/about')
    expect(page.modified).toBe('2026-05-01T00:00:00Z')
    expect(page.availableLocales.sort()).toEqual(['en', 'fr', 'it'])
    expect(page.uriByLocale.get('it')).toBe('/chi-siamo')
    expect(page.uriByLocale.get('en')).toBe('/about')
    expect(page.uriByLocale.get('fr')).toBe('/a-propos')
  })

  it('keeps the node uri as enUri when locale is EN', async () => {
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            uri: '/about/',
            modifiedGmt: '2026-05-01',
            translations: [{ language: { code: 'IT' }, uri: '/it/chi-siamo/' }],
          },
        ],
      },
    })

    const [page] = await getAllPages('en')

    expect(page.enUri).toBe('/about')
    expect(page.availableLocales.sort()).toEqual(['en', 'it'])
    expect(page.uriByLocale.get('en')).toBe('/about')
    expect(page.uriByLocale.get('it')).toBe('/chi-siamo')
  })

  it('strips the Polylang locale prefix when a page has no EN translation', async () => {
    // Regression for the /pt/pt/… doubled-prefix bug: a page with no English
    // translation must fall back to its own URI with the /pt prefix stripped,
    // so the sitemap route can add exactly one locale segment.
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            uri: '/pt/governanca/governanca-de-ia/',
            modifiedGmt: '2026-05-01',
            translations: [
              {
                language: { code: 'FR' },
                uri: '/fr/gouvernance/gouvernance-de-lia/',
              },
            ],
          },
        ],
      },
    })

    const [page] = await getAllPages('pt')

    expect(page.enUri).toBe('/governanca/governanca-de-ia')
    expect(page.availableLocales.sort()).toEqual(['fr', 'pt'])
    expect(page.uriByLocale.get('pt')).toBe('/governanca/governanca-de-ia')
    expect(page.uriByLocale.get('fr')).toBe('/gouvernance/gouvernance-de-lia')
  })

  it('preserves WP slug-collision suffixes per locale (real /about pattern)', async () => {
    // Polylang free can't share slugs across languages, so every non-EN
    // translation of /about lands as /<lang>/about-N. The sitemap must emit
    // those exact URLs in the hreflang alternates, not derive them from the
    // EN slug, or Google sees a sitemap claiming URLs that don't match WP's
    // canonical. Mirrors the live WP data for EN page id 5.
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            uri: '/about/',
            modifiedGmt: '2026-02-28T14:11:37',
            translations: [
              { language: { code: 'IT' }, uri: '/it/about-2/' },
              { language: { code: 'ES' }, uri: '/es/about-3/' },
              { language: { code: 'FR' }, uri: '/fr/about-4/' },
              { language: { code: 'PT' }, uri: '/pt/about-5/' },
              { language: { code: 'DE' }, uri: '/de/about-6/' },
            ],
          },
        ],
      },
    })

    const [page] = await getAllPages('en')

    expect(page.uriByLocale.get('en')).toBe('/about')
    expect(page.uriByLocale.get('it')).toBe('/about-2')
    expect(page.uriByLocale.get('es')).toBe('/about-3')
    expect(page.uriByLocale.get('fr')).toBe('/about-4')
    expect(page.uriByLocale.get('pt')).toBe('/about-5')
    expect(page.uriByLocale.get('de')).toBe('/about-6')
  })

  it('does not double-Z a modifiedGmt that already ends with Z', async () => {
    // Belt-and-suspenders: the toLastmodUtc helper is idempotent. If WP ever
    // starts emitting *Gmt fields with a trailing Z (some plugins normalize
    // them), the helper must not produce "...ZZ" — a sitemap validator would
    // reject that as an invalid date.
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            uri: '/already-utc',
            modifiedGmt: '2026-05-01T00:00:00Z',
          },
        ],
      },
    })

    const [page] = await getAllPages('en')

    expect(page.modified).toBe('2026-05-01T00:00:00Z')
  })

  it('passes through a URI that already has no trailing slash', async () => {
    // Belt-and-suspenders: WordPress in practice always emits trailing slashes
    // on page URIs, but the trailing-slash strip must be a no-op for already-
    // clean URIs (and for translations === undefined, a real case for an
    // English page with no other languages yet).
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            uri: '/about',
            modifiedGmt: '2026-05-01',
          },
        ],
      },
    })

    const [page] = await getAllPages('en')

    expect(page.enUri).toBe('/about')
    expect(page.uriByLocale.get('en')).toBe('/about')
    expect(page.availableLocales).toEqual(['en'])
  })

  it('keeps the home URI as "/" (does not strip the lone slash)', async () => {
    // WordPress emits "/" for the front page; the trailing-slash strip must
    // not collapse it to "" or the sitemap will emit "https://…<empty>".
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            uri: '/',
            modifiedGmt: '2026-05-01',
            translations: [{ language: { code: 'IT' }, uri: '/it/' }],
          },
        ],
      },
    })

    const [page] = await getAllPages('en')

    expect(page.enUri).toBe('/')
    expect(page.uriByLocale.get('en')).toBe('/')
    expect(page.uriByLocale.get('it')).toBe('/')
  })

  it('returns [] if wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getAllPages('en')).resolves.toEqual([])
  })
})

describe('tag queries', () => {
  it.each([GET_TAGS, GET_POSTS, GET_POSTS_BY_AUTHOR, GET_POST_BY_SLUG])(
    'ask for the English slug, which is the address of a tag page',
    (query) => {
      expect(query).toMatch(/translation\(language: EN\) \{\s+slug\s+\}/)
    }
  )

  it('include tags without WordPress articles, which name Substack tags', () => {
    expect(GET_TAGS).toContain('hideEmpty: false')
  })
})

describe('getPostContents', () => {
  it('reads the text of every article in the language', async () => {
    wpQueryMock
      .mockResolvedValueOnce({
        posts: {
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
          nodes: [{ slug: 'uno', content: 'Testo uno' }],
        },
      })
      .mockResolvedValueOnce({
        posts: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [{ slug: 'due', content: null }],
        },
      })

    expect([...(await getPostContents('it'))]).toEqual([
      ['uno', 'Testo uno'],
      ['due', ''],
    ])
    expect(wpQueryMock.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      [GET_POST_CONTENTS, { language: 'IT', after: null }],
      [GET_POST_CONTENTS, { language: 'IT', after: 'c1' }],
    ])
  })

  it('asks for few enough texts to stay under the 2 MB cache limit', () => {
    expect(GET_POST_CONTENTS).toContain('first: 25')
  })

  it('is empty when WordPress cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    wpQueryMock.mockRejectedValueOnce(new Error('down'))
    expect((await getPostContents('it')).size).toBe(0)
  })
})

describe('getTagNames', () => {
  const node = (name: string, slug: string, english: string | null) => ({
    name,
    slug,
    translation: english ? { slug: english } : null,
  })

  it('names every tag of the language by its English slug', async () => {
    wpQueryMock
      .mockResolvedValueOnce({
        tags: {
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
          nodes: [node('introduzione', 'introduzione-it', 'intro')],
        },
      })
      .mockResolvedValueOnce({
        tags: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [node('comunità', 'comunita-it', null)],
        },
      })

    expect([...(await getTagNames('it'))]).toEqual([
      ['intro', 'introduzione'],
      ['comunita-it', 'comunità'],
    ])
    expect(wpQueryMock.mock.calls.map((call) => call[1])).toEqual([
      { language: 'IT', after: null },
      { language: 'IT', after: 'c1' },
    ])
  })

  it('is empty when the tags cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))
    expect((await getTagNames('it')).size).toBe(0)
  })
})

describe('articles written on Substack', () => {
  const url = 'https://catholicdigitalcommons.substack.com/p/one'
  const settings = (over: object) => ({ postSettings: { ...over } })
  const original = {
    slug: 'one',
    dateGmt: '2026-12-01',
    ...settings({ substackUrl: url, translatedFrom: null }),
    translations: [{ language: { code: 'IT' }, slug: 'uno' }],
  }
  const translation = {
    slug: 'uno',
    dateGmt: '2026-12-01',
    ...settings({
      substackUrl: url,
      translatedFrom: ['en'],
      translationReviewed: true,
    }),
    translations: [
      { language: { code: 'EN' }, slug: 'one' },
      { language: { code: 'DE' }, slug: 'eins' },
    ],
  }
  const ours = {
    slug: 'ours',
    dateGmt: '2026-12-02',
    ...settings({ substackUrl: null, translatedFrom: ['en'] }),
    translations: [{ language: { code: 'EN' }, slug: 'ours-en' }],
  }
  const answer = { posts: { nodes: [original, translation, ours] } }

  it('lists translations, but not our copy of the original', async () => {
    wpQueryMock.mockResolvedValue(answer)
    const slugs = ['uno', 'ours']
    expect((await getPosts('it'))?.map((p) => p.slug)).toEqual(slugs)
    expect(
      (await getPostsByAuthor('ann' as Nicename, 'it'))?.map((p) => p.slug)
    ).toEqual(slugs)
  })

  it('keeps the original out of the sitemap and its language links', async () => {
    wpQueryMock.mockResolvedValueOnce(answer)
    const entries = await getPostsForSitemap('it')
    expect(entries.map((e) => [e.slug, e.translations])).toEqual([
      ['uno', [{ code: 'de', slug: 'eins' }]],
      ['ours', [{ code: 'en', slug: 'ours-en' }]],
    ])
  })
})

describe('getPostsForSitemap mapping', () => {
  it('filters posts with hideFromBlog=true', async () => {
    wpQueryMock.mockResolvedValueOnce({
      posts: {
        nodes: [
          {
            slug: 'visible',
            dateGmt: '2026-01-01',
            modifiedGmt: '2026-04-01',
            postSettings: { hideFromBlog: false },
            translations: [],
          },
          {
            slug: 'hidden',
            dateGmt: '2026-01-02',
            modifiedGmt: '2026-04-02',
            postSettings: { hideFromBlog: true },
            translations: [],
          },
        ],
      },
    })

    const result = await getPostsForSitemap('en')

    expect(result.map((p) => p.slug)).toEqual(['visible'])
  })

  it('falls back to date when modified is missing and translations is undefined', async () => {
    // Covers both ?? short-circuits in one mock: `p.modifiedGmt ?? p.dateGmt`
    // (the dateGmt arm) and `p.translations ?? []` (the [] arm). Real WP
    // responses can omit translations entirely for single-locale posts.
    wpQueryMock.mockResolvedValueOnce({
      posts: {
        nodes: [
          {
            slug: 'no-modified',
            dateGmt: '2026-01-15',
            modifiedGmt: null,
            postSettings: null,
          },
        ],
      },
    })

    const [post] = await getPostsForSitemap('en')
    expect(post.modified).toBe('2026-01-15')
    expect(post.translations).toEqual([])
  })

  it('lowercases translation language codes', async () => {
    wpQueryMock.mockResolvedValueOnce({
      posts: {
        nodes: [
          {
            slug: 'p',
            dateGmt: '2026-01-01',
            modifiedGmt: '2026-01-01',
            postSettings: { hideFromBlog: false },
            translations: [
              { language: { code: 'IT' }, slug: 'p-it' },
              { language: { code: 'FR' }, slug: 'p-fr' },
            ],
          },
        ],
      },
    })

    const [post] = await getPostsForSitemap('en')
    expect(post.translations).toEqual([
      { code: 'it', slug: 'p-it' },
      { code: 'fr', slug: 'p-fr' },
    ])
  })

  it('returns [] if wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getPostsForSitemap('en')).resolves.toEqual([])
  })
})

describe('getProjectsForSitemap mapping', () => {
  it('maps modified, slug, and lowercased translation codes', async () => {
    // Full ISO datetime input (matches actual WPGraphQL *Gmt format) so
    // the test exercises toLastmodUtc's Z-append branch through this
    // mapper, not just the shared helper via getAllPages.
    wpQueryMock.mockResolvedValueOnce({
      projects: {
        nodes: [
          {
            slug: 'foo',
            dateGmt: '2026-02-01T00:00:00',
            modifiedGmt: '2026-03-01T12:34:56',
            translations: [{ language: { code: 'ES' }, slug: 'foo-es' }],
          },
        ],
      },
    })

    const [project] = await getProjectsForSitemap('en')
    expect(project).toEqual({
      slug: 'foo',
      modified: '2026-03-01T12:34:56Z',
      translations: [{ code: 'es', slug: 'foo-es' }],
    })
  })

  it('falls back to date when modified is missing and translations is undefined', async () => {
    // Mirrors the post-fallback test: covers `p.modifiedGmt ?? p.dateGmt`
    // (dateGmt arm) and `p.translations ?? []` (the [] arm).
    wpQueryMock.mockResolvedValueOnce({
      projects: {
        nodes: [{ slug: 'bar', dateGmt: '2026-01-15', modifiedGmt: null }],
      },
    })

    const [project] = await getProjectsForSitemap('en')
    expect(project.modified).toBe('2026-01-15')
    expect(project.translations).toEqual([])
  })

  it('returns [] if wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getProjectsForSitemap('en')).resolves.toEqual([])
  })
})

describe('getAcademicCollaborationsForSitemap mapping', () => {
  it('maps modified, slug, and lowercased translation codes', async () => {
    // Full ISO datetime input — exercises toLastmodUtc's Z-append branch
    // through this mapper (mirrors the projects test).
    wpQueryMock.mockResolvedValueOnce({
      academicCollaborations: {
        nodes: [
          {
            slug: 'notre-dame',
            dateGmt: '2026-02-01T00:00:00',
            modifiedGmt: '2026-03-01T12:34:56',
            translations: [{ language: { code: 'IT' }, slug: 'notre-dame-it' }],
          },
        ],
      },
    })

    const [collab] = await getAcademicCollaborationsForSitemap('en')
    expect(collab).toEqual({
      slug: 'notre-dame',
      modified: '2026-03-01T12:34:56Z',
      translations: [{ code: 'it', slug: 'notre-dame-it' }],
    })
  })

  it('falls back to date when modified is absent and translations is undefined', async () => {
    // Mirrors the post-fallback test: covers `c.modifiedGmt ?? c.dateGmt`
    // (dateGmt arm) and `c.translations ?? []` (the [] arm).
    wpQueryMock.mockResolvedValueOnce({
      academicCollaborations: {
        nodes: [{ slug: 'oxford', dateGmt: '2026-01-15', modifiedGmt: null }],
      },
    })

    const [collab] = await getAcademicCollaborationsForSitemap('en')
    expect(collab.modified).toBe('2026-01-15')
    expect(collab.translations).toEqual([])
  })

  it('returns [] if wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getAcademicCollaborationsForSitemap('en')).resolves.toEqual([])
  })
})

describe('getPostBySlug error + EN-locale paths', () => {
  it('returns null and swallows the error when wpQuery throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('GraphQL down'))

    await expect(getPostBySlug('p', 'en')).resolves.toBeNull()
  })

  it('does not refetch when locale is EN and translation is null', async () => {
    wpQueryMock.mockResolvedValueOnce({ post: { translation: null } })

    await expect(getPostBySlug('p', 'en')).resolves.toBeNull()
    expect(wpQueryMock).toHaveBeenCalledOnce()
  })
})

describe('getPosts', () => {
  it('follows pageInfo past the first 100 posts', async () => {
    wpQueryMock
      .mockResolvedValueOnce({
        posts: {
          nodes: [{ title: 'A' }],
          pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
        },
      })
      .mockResolvedValueOnce({
        posts: {
          nodes: [{ title: 'B' }],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      })

    const posts = await getPosts('it')

    expect(posts?.map((p) => p.title)).toEqual(['A', 'B'])
    expect(wpQueryMock.mock.calls.map((call) => call[1])).toEqual([
      expect.objectContaining({ language: 'IT' }),
      expect.objectContaining({ language: 'IT', after: 'cursor-1' }),
    ])
  })

  it('filters posts with hideFromBlog=true', async () => {
    wpQueryMock.mockResolvedValueOnce({
      posts: {
        nodes: [
          {
            databaseId: 1,
            title: 'Visible',
            postSettings: { hideFromBlog: false },
          },
          {
            databaseId: 2,
            title: 'Hidden',
            postSettings: { hideFromBlog: true },
          },
          { databaseId: 3, title: 'No-flag', postSettings: null },
        ],
      },
    })

    const posts = await getPosts('en')
    expect(posts?.map((p) => p.title)).toEqual(['Visible', 'No-flag'])
  })

  it('returns null when WordPress cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getPosts('en')).resolves.toBeNull()
  })

  it('returns null when a later page fails, not the first page alone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockResolvedValueOnce({
      posts: {
        nodes: [{ databaseId: 1, title: 'First' }],
        pageInfo: { hasNextPage: true, endCursor: 'c1' },
      },
    })
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getPosts('en')).resolves.toBeNull()
  })
})

describe('getProjects', () => {
  it('returns the projects list from GraphQL', async () => {
    const projects = [{ databaseId: 10 }, { databaseId: 11 }]
    wpQueryMock.mockResolvedValueOnce({ projects: { nodes: projects } })

    await expect(getProjects('en')).resolves.toEqual(projects)
  })

  it('returns [] when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getProjects('en')).resolves.toEqual([])
  })
})

describe('getProject', () => {
  it('returns the translated project when present', async () => {
    const project = { databaseId: 42, title: 'Progetto IT' }
    wpQueryMock.mockResolvedValueOnce({ project: { translation: project } })

    await expect(getProject('slug', 'it')).resolves.toEqual(project)
  })

  it('returns null when no translation exists (no EN fallback)', async () => {
    // Unlike getPage / getPostBySlug, getProject does NOT fall back to
    // the EN version — projects are expected to exist in every locale.
    wpQueryMock.mockResolvedValueOnce({ project: { translation: null } })

    await expect(getProject('slug', 'fr')).resolves.toBeNull()
    expect(wpQueryMock).toHaveBeenCalledOnce()
  })

  it('returns null when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getProject('slug', 'en')).resolves.toBeNull()
  })
})

describe('getProjectPreview', () => {
  it('fetches by database id with draft auth and no translation hop', async () => {
    const project = { databaseId: 42, title: 'Draft project' }
    wpQueryMock.mockResolvedValueOnce({ project })

    await expect(getProjectPreview(42)).resolves.toEqual(project)

    const [, variables, options] = wpQueryMock.mock.calls[0]
    expect(variables).toEqual({ id: '42' })
    expect(options).toEqual({ draft: true })
  })

  it('returns null when the project does not exist', async () => {
    wpQueryMock.mockResolvedValueOnce({ project: null })

    await expect(getProjectPreview(999)).resolves.toBeNull()
  })

  it('returns null when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getProjectPreview(42)).resolves.toBeNull()
  })
})

describe('getAcademicCollaboration', () => {
  it('returns the translated collaboration when present', async () => {
    const collab = { databaseId: 100, title: 'Catholic U' }
    wpQueryMock.mockResolvedValueOnce({
      academicCollaboration: { translation: collab },
    })

    await expect(getAcademicCollaboration('slug', 'it')).resolves.toEqual(
      collab
    )
  })

  it('returns null when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getAcademicCollaboration('slug', 'en')).resolves.toBeNull()
  })
})

describe('getAcademicCollaborationPreview', () => {
  it('fetches by database id with draft auth and no translation hop', async () => {
    const collab = { databaseId: 1593, title: 'Draft collab' }
    wpQueryMock.mockResolvedValueOnce({ academicCollaboration: collab })

    await expect(getAcademicCollaborationPreview(1593)).resolves.toEqual(collab)

    const [, variables, options] = wpQueryMock.mock.calls[0]
    expect(variables).toEqual({ id: '1593' })
    expect(options).toEqual({ draft: true })
  })

  it('returns null when the collaboration does not exist', async () => {
    wpQueryMock.mockResolvedValueOnce({ academicCollaboration: null })

    await expect(getAcademicCollaborationPreview(999)).resolves.toBeNull()
  })

  it('returns null when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getAcademicCollaborationPreview(1593)).resolves.toBeNull()
  })
})

describe('getSponsors', () => {
  it('returns the sponsors list from GraphQL', async () => {
    const sponsors = [{ databaseId: 50 }, { databaseId: 51 }]
    wpQueryMock.mockResolvedValueOnce({ sponsors: { nodes: sponsors } })

    await expect(getSponsors('en')).resolves.toEqual(sponsors)
  })

  it('returns [] when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getSponsors('en')).resolves.toEqual([])
  })
})

describe('getPartners', () => {
  it('returns the partners list from GraphQL, in the requested language', async () => {
    const partners = [{ title: 'A' }, { title: 'B' }]
    wpQueryMock.mockResolvedValueOnce({ partners: { nodes: partners } })

    await expect(getPartners('it')).resolves.toEqual(partners)
    expect(wpQueryMock).toHaveBeenLastCalledWith(
      expect.stringContaining('partners('),
      { language: 'IT' }
    )
  })

  it('returns [] when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getPartners('en')).resolves.toEqual([])
  })
})

describe('getChildPages error path', () => {
  it('returns [] when wpQuery rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('boom'))

    await expect(getChildPages(123, 'en')).resolves.toEqual([])
  })
})

describe('getChildPages mapping', () => {
  it('returns the node slug for the default locale', async () => {
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            title: 'Standards',
            slug: 'standards',
            modified: '2026-04-01',
          },
        ],
      },
    })

    const [page] = await getChildPages(123, 'en')
    expect(page.slug).toBe('standards')
    expect(page.title).toBe('Standards')
  })

  it('returns the localized slug for a non-default locale', async () => {
    // The query filters children by language, so node.slug is already the
    // requested locale's slug — no EN reconversion (that bred cross-language
    // TOC links like /it/governance-2/research).
    wpQueryMock.mockResolvedValueOnce({
      pages: {
        nodes: [
          {
            title: 'Standard',
            slug: 'standard',
            modified: '2026-04-01',
          },
        ],
      },
    })

    const [page] = await getChildPages(123, 'it')
    expect(page.slug).toBe('standard')
  })
})

describe('getTranslationOrigin', () => {
  /** An English article, as WordPress describes its origin. */
  const article = (
    translatedFrom: string[] | null,
    translations = [{ slug: 'originale', language: { code: 'IT' } }]
  ) => ({
    language: { code: 'EN' },
    origin: { translatedFrom },
    translations,
  })

  it('gives the language and address of the original', async () => {
    wpQueryMock.mockResolvedValueOnce({
      post: { translation: article(['it']) },
    })

    await expect(getTranslationOrigin('p', 'en')).resolves.toEqual({
      locale: 'it',
      path: '/blog/originale',
    })
    expect(wpQueryMock.mock.calls[0][1]).toEqual({ slug: 'p', language: 'EN' })
  })

  it('gives no address when the original is not public', async () => {
    wpQueryMock.mockResolvedValueOnce({
      post: {
        translation: article(
          ['it'],
          [{ slug: 'el-original', language: { code: 'ES' } }]
        ),
      },
    })

    await expect(getTranslationOrigin('p', 'en')).resolves.toEqual({
      locale: 'it',
      path: null,
    })
  })

  it.each([
    ['no setting', null],
    ['an empty list', []],
    ['an empty value', ['']],
    ['an unknown language', ['xx']],
    ["the article's own language", ['en']],
  ])('gives null for %s', async (_, translatedFrom) => {
    wpQueryMock.mockResolvedValueOnce({
      post: { translation: article(translatedFrom) },
    })

    await expect(getTranslationOrigin('p', 'en')).resolves.toBeNull()
  })

  it('gives null once a person has reviewed the translation', async () => {
    const reviewed = article(['it'])
    wpQueryMock.mockResolvedValueOnce({
      post: {
        translation: {
          ...reviewed,
          origin: {
            translatedFrom: ['it'],
            translationReviewed: true,
          },
        },
      },
    })

    await expect(getTranslationOrigin('p', 'en')).resolves.toBeNull()
    expect(wpQueryMock.mock.calls[0][0]).toContain('translationReviewed')
  })

  it('describes the English article when the page falls back to it', async () => {
    wpQueryMock
      .mockResolvedValueOnce({ post: { translation: null } })
      .mockResolvedValueOnce({ post: { translation: article(['it']) } })

    await expect(getTranslationOrigin('p', 'fr')).resolves.toEqual({
      locale: 'it',
      path: '/blog/originale',
    })
    expect(wpQueryMock.mock.calls.map((call) => call[1])).toEqual([
      { slug: 'p', language: 'FR' },
      { slug: 'p', language: 'EN' },
    ])
  })

  it('does not ask twice when there is no English article', async () => {
    wpQueryMock.mockResolvedValueOnce({ post: { translation: null } })

    await expect(getTranslationOrigin('p', 'en')).resolves.toBeNull()
    expect(wpQueryMock).toHaveBeenCalledOnce()
  })

  it('does not look at the English article when the translation exists', async () => {
    wpQueryMock.mockResolvedValueOnce({
      post: { translation: { ...article(null), language: { code: 'FR' } } },
    })

    await expect(getTranslationOrigin('p', 'fr')).resolves.toBeNull()
    expect(wpQueryMock).toHaveBeenCalledOnce()
  })

  it('gives null when WordPress does not know the field', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(
      new Error('Cannot query field "translatedFrom"')
    )

    await expect(getTranslationOrigin('p', 'en')).resolves.toBeNull()
  })

  it('reads a draft by id in preview', async () => {
    wpQueryMock.mockResolvedValueOnce({ post: article(['it']) })

    await expect(getTranslationOriginPreview(42)).resolves.toEqual({
      locale: 'it',
      path: '/blog/originale',
    })
    expect(wpQueryMock).toHaveBeenCalledWith(
      expect.any(String),
      { id: '42' },
      { draft: true }
    )
  })
})

describe('getPageTranslationOrigin', () => {
  const page = (
    translationReviewed: boolean | null,
    uri = '/about/bylaws/'
  ) => ({
    page: {
      language: { code: 'IT' },
      origin: { translatedFrom: ['en'], translationReviewed },
      translations: [{ slug: 'bylaws', uri, language: { code: 'EN' } }],
    },
  })

  it('gives the full address of the original page', async () => {
    wpQueryMock.mockResolvedValueOnce(page(null))
    await expect(getPageTranslationOrigin(7)).resolves.toEqual({
      locale: 'en',
      path: '/about/bylaws',
    })
    expect(wpQueryMock.mock.calls[0].slice(1)).toEqual([
      { id: '7' },
      { draft: false },
    ])
  })

  it('leaves the language prefix to the link', async () => {
    const answer = page(null, '/es/acerca/estatutos/')
    answer.page.origin.translatedFrom = ['es']
    answer.page.translations[0].language.code = 'ES'
    wpQueryMock.mockResolvedValueOnce(answer)
    await expect(getPageTranslationOrigin(7)).resolves.toEqual({
      locale: 'es',
      path: '/acerca/estatutos',
    })
  })

  it('gives null for a reviewed page, and when WordPress cannot say', async () => {
    wpQueryMock.mockResolvedValueOnce(page(true))
    await expect(getPageTranslationOrigin(7)).resolves.toBeNull()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    wpQueryMock.mockRejectedValueOnce(new Error('unknown field'))
    await expect(getPageTranslationOrigin(7)).resolves.toBeNull()
  })
})
