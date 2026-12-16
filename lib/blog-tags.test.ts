import { describe, expect, it } from 'vitest'
import { decodeTagSlug, substackTags, tagHref, wpTags } from './blog-tags'

const wp = (name: string, slug: string, english: string | null = null) => ({
  name,
  slug,
  translation: english ? { slug: english } : null,
})

describe('wpTags', () => {
  it('pairs the English slug with the name in the language', () => {
    expect(wpTags([wp('comunità', 'comunita-it', 'community')])).toEqual([
      { slug: 'community', name: 'comunità' },
    ])
  })

  it('uses the own slug of a tag without an English translation', () => {
    expect(wpTags([wp('comunità', 'comunita-it')])[0].slug).toBe('comunita-it')
  })

  it('decodes the name and the slug', () => {
    expect(wpTags([wp('Faith &amp; reason', '%c3%a9tude')])).toEqual([
      { slug: 'étude', name: 'Faith & reason' },
    ])
  })

  it('lists a slug once, and nothing without tags', () => {
    expect(wpTags([wp('a', 'a-it', 'a'), wp('A', 'a')])).toEqual([
      { slug: 'a', name: 'a' },
    ])
    expect(wpTags(undefined)).toEqual([])
  })
})

describe('substackTags', () => {
  it("prefers WordPress's name over Substack's", () => {
    const tags = [
      { slug: 'intro', name: 'intro' },
      { slug: 'building', name: 'Building' },
    ]
    expect(substackTags(tags, new Map([['intro', 'introduzione']]))).toEqual([
      { slug: 'intro', name: 'introduzione' },
      { slug: 'building', name: 'Building' },
    ])
  })

  it('is empty for a post without tags', () => {
    expect(substackTags(undefined, new Map())).toEqual([])
  })
})

describe('tag addresses', () => {
  it('encodes the slug, and reads it back', () => {
    expect(tagHref('étude')).toBe('/blog/tag/%C3%A9tude')
    expect(decodeTagSlug('%C3%A9tude')).toBe('étude')
  })

  it('is null for a malformed address', () => {
    expect(decodeTagSlug('%')).toBeNull()
  })
})
