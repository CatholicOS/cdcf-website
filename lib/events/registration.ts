export type RegistrationPlatform = 'luma' | 'eventbrite' | 'other'

/** Whether a string is an absolute http(s) URL. */
export function isHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * Classify a registration URL by host. Only absolute http(s) URLs are
 * accepted; anything else (relative, javascript:, empty) yields null.
 */
export function registrationPlatform(
  url: string | null | undefined
): RegistrationPlatform | null {
  if (!isHttpUrl(url)) return null
  const host = new URL(url).hostname.toLowerCase()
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
