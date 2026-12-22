import { describe, expect, it } from 'vitest'
import { decodeEntities } from './decode-entities'

describe('decodeEntities', () => {
  it('decodes decimal, hex and named entities', () => {
    expect(decodeEntities('It&#8217;s &#x2014; &amp; &lt;b&gt;')).toBe(
      'It’s — & <b>'
    )
  })

  it('leaves unknown named entities as written', () => {
    expect(decodeEntities('&bogus;')).toBe('&bogus;')
  })

  it('decodes the highest valid code point', () => {
    expect(decodeEntities('&#x10FFFF;')).toBe('\u{10FFFF}')
  })

  it.each([
    '&#x110000;',
    '&#1114112;',
    '&#0;',
    '&#xD800;',
    '&#57343;',
    '&#99999999999999999999;',
  ])('replaces the invalid code point %s with U+FFFD', (entity) => {
    expect(decodeEntities(`a${entity}b`)).toBe('a�b')
  })

  it('decodes in one pass: a decoded entity is never decoded again', () => {
    expect(decodeEntities('&#x26;lt;')).toBe('&lt;')
    expect(decodeEntities('&#38;gt;')).toBe('&gt;')
    expect(decodeEntities('&amp;#x41;')).toBe('&#x41;')
  })
})
