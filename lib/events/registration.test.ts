import { describe, expect, it } from 'vitest'
import { registrationPlatform } from './registration'

describe('registrationPlatform', () => {
  it.each([
    ['https://luma.com/rerimg61', 'luma'],
    ['https://lu.ma/abc', 'luma'],
    ['https://www.eventbrite.com/e/1', 'eventbrite'],
    ['https://www.eventbrite.it/e/1', 'eventbrite'],
    ['https://diocese.org/v2s', 'other'],
    ['javascript:alert(1)', null],
    ['/relative', null],
    ['', null],
    [null, null],
    [undefined, null],
  ])('%s → %s', (url, expected) =>
    expect(registrationPlatform(url)).toBe(expected)
  )
})
