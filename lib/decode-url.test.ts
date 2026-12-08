import { describe, expect, it } from 'vitest'
import { decodeUrl } from './decode-url'

describe('decodeUrl', () => {
  it('decodes percent-encoded characters', () => {
    expect(decodeUrl('https://cms.example.org/wp-content/caf%C3%A9.jpg')).toBe(
      'https://cms.example.org/wp-content/café.jpg'
    )
  })

  it('returns a URL without escapes unchanged', () => {
    expect(decodeUrl('https://cms.example.org/a.jpg')).toBe(
      'https://cms.example.org/a.jpg'
    )
  })

  it('returns the URL as given when an escape is malformed', () => {
    const url = 'https://cms.example.org/wp-content/100%-catholic.jpg'
    expect(decodeUrl(url)).toBe(url)
  })

  it('returns the URL as given when an escape is not valid UTF-8', () => {
    const url = 'https://cms.example.org/wp-content/%E0%A4%A.jpg'
    expect(decodeUrl(url)).toBe(url)
  })
})
