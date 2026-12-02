import { describe, expect, it } from 'vitest'
import { registrationPlatform } from './registration'

describe('registrationPlatform', () => {
  it.each([
    ['https://luma.com/rerimg61', 'luma'],
    ['https://lu.ma/abc', 'luma'],
    ['https://www.eventbrite.com/e/1', 'eventbrite'],
    ['https://www.eventbrite.it/e/1', 'eventbrite'],
    ['https://eventbrite.com/e/1', 'eventbrite'],
    ['https://www.eventbrite.co.uk/e/1', 'eventbrite'],
    ['https://www.eventbrite.com.au/e/1', 'eventbrite'],
    ['https://www.eventbrite.com.br/e/1', 'eventbrite'],
    ['https://www.eventbrite.co/e/1', 'eventbrite'],
    ['https://eventbrite.com.attacker.example/e/1', 'other'],
    ['https://eventbrite.evil.com/e/1', 'other'],
    ['https://www.eventbrite.xyz/e/1', 'other'],
    ['https://noteventbrite.com/e/1', 'other'],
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
