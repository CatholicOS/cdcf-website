import { describe, expect, it } from 'vitest'
import {
  canonicalArticleUrl,
  isArticlePath,
  isSubstackOriginal,
} from './article-address'

const SUBSTACK = 'https://catholicdigitalcommons.substack.com/p/one'
const SITE = 'https://catholicdigitalcommons.org'
const post = (slug: string, substackUrl: string | null, from?: string) => ({
  slug,
  postSettings: { substackUrl, translatedFrom: from ? [from] : null },
})

describe('isSubstackOriginal', () => {
  it('tells our copy from a translation and from our own articles', () => {
    expect(isSubstackOriginal(post('one', SUBSTACK))).toBe(true)
    expect(isSubstackOriginal(post('uno', SUBSTACK, 'en'))).toBe(false)
    expect(isSubstackOriginal(post('ours', null, 'en'))).toBe(false)
    expect(isSubstackOriginal({ postSettings: null })).toBe(false)
    expect(isSubstackOriginal({})).toBe(false)
  })
})

describe('canonicalArticleUrl', () => {
  it('is on Substack for our copy, whatever language it is shown under', () => {
    expect(canonicalArticleUrl(post('one', SUBSTACK), 'en')).toBe(SUBSTACK)
    expect(canonicalArticleUrl(post('one', SUBSTACK), 'it')).toBe(SUBSTACK)
  })

  it('is its own address for a translation or our own article', () => {
    expect(canonicalArticleUrl(post('uno', SUBSTACK, 'en'), 'it')).toBe(
      `${SITE}/it/blog/uno`
    )
    expect(canonicalArticleUrl(post('ours', null), 'en')).toBe(
      `${SITE}/blog/ours`
    )
  })
})

describe('isArticlePath', () => {
  it.each(['/blog/x', '/it/blog/x', '/de/blog/all-saints', '/blog/x/'])(
    'is true for %s',
    (path) => expect(isArticlePath(path)).toBe(true)
  )
  it.each([
    '/blog',
    '/it/blog',
    '/blog/all',
    '/blog/authors',
    '/it/blog/search',
    '/blog/tag/x',
    '/blog/page/2',
    '/blog/authors/x',
    '/projects/x',
    '/xx/blog/x',
  ])('is false for %s', (path) => expect(isArticlePath(path)).toBe(false))
})
