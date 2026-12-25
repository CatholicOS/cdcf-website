import { describe, expect, it } from 'vitest'
import { articleErrorKey, parseArticleSave, toLocalInput } from './my-articles'

const body = {
  version: 'v',
  title: 'T',
  content: '<p>x</p>',
  excerpt: '',
  cover_id: 0,
}

describe('parseArticleSave', () => {
  it('fills in a plain save and drops unknown fields', () => {
    expect(parseArticleSave({ ...body, status: 'publish' })).toEqual({
      ...body,
      action: 'save',
      lossless: false,
      publish_at: '',
      translate: false,
    })
  })

  it.each([
    ['title', 1],
    ['content', undefined],
    ['cover_id', -1],
    ['cover_id', 1.5],
    ['translate', 'yes'],
    ['publish_at', 5],
    ['action', 'trash'],
  ])('names a wrong %s', (field, value) => {
    expect(parseArticleSave({ ...body, [field]: value })).toBe(field)
  })
})

describe('articleErrorKey', () => {
  it.each([
    [401, undefined, 'expired'],
    [409, 'article_changed', 'changed'],
    [409, 'edit_in_wordpress', 'inWordPress'],
    [400, 'invalid_date', 'date'],
    [413, 'file_too_large', 'tooLarge'],
    [500, undefined, 'generic'],
  ])('%s %s is %s', (status, code, key) => {
    expect(articleErrorKey(status, code)).toBe(key)
  })
})

it('writes a local time that reads back as the same minute', () => {
  const date = new Date(2027, 0, 5, 9, 3)
  expect(toLocalInput(date)).toBe('2027-01-05T09:03')
  expect(new Date(toLocalInput(date)).getTime()).toBe(date.getTime())
})
