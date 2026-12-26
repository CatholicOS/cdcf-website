import { describe, expect, it } from 'vitest'
import {
  type ArticleComment,
  commentLength,
  commentParts,
  threadsOf,
} from './comments'

const links = (text: string) =>
  commentParts(text)
    .filter((part) => part.href)
    .map((part) => part.href)

describe('commentParts', () => {
  it('leaves the punctuation around an address as text', () => {
    expect(commentParts('see https://a.org/x_(y), ok.')).toEqual([
      { text: 'see ', at: 0 },
      { text: 'https://a.org/x_(y)', at: 4, href: 'https://a.org/x_(y)' },
      { text: ', ok.', at: 23 },
    ])
    expect(links('(https://a.org/x) "http://b.org"')).toEqual([
      'https://a.org/x',
      'http://b.org',
    ])
  })

  it.each(['javascript:alert(1)', 'www.a.org', 'https://', 'a < b'])(
    'keeps %s as text',
    (text) => expect(commentParts(text)).toEqual([{ text, at: 0 }])
  )

  it('loses nothing', () => {
    const text = 'https://a.org\nand https://b.org/?q=1&r=2 end'
    expect(
      commentParts(text)
        .map((p) => p.text)
        .join('')
    ).toBe(text)
  })
})

it('counts characters as WordPress does', () => {
  expect(commentLength(' é😀 ')).toBe(2)
  expect(commentLength('a\r\n\r\n\n\nb\u0007')).toBe(4)
})

it('groups answers under the first comment of their thread', () => {
  const c = (id: number, thread: number) => ({ id, thread }) as ArticleComment
  expect(threadsOf([c(1, 1), c(3, 1), c(2, 2)])).toEqual([
    { first: c(1, 1), answers: [c(3, 1)] },
    { first: c(2, 2), answers: [] },
  ])
})
