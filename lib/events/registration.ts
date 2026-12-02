export type RegistrationPlatform = 'luma' | 'eventbrite' | 'other'

/**
 * Classify a registration URL by host. Only absolute http(s) URLs are
 * accepted; anything else (relative, javascript:, empty) yields null.
 */
export function registrationPlatform(
  url: string | null | undefined
): RegistrationPlatform | null {
  if (!url) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  const host = parsed.hostname.toLowerCase()
  if (
    host === 'luma.com' ||
    host.endsWith('.luma.com') ||
    host === 'lu.ma' ||
    host.endsWith('.lu.ma')
  ) {
    return 'luma'
  }
  if (/(^|\.)eventbrite\.[a-z.]+$/.test(host)) return 'eventbrite'
  return 'other'
}
