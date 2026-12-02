export type RegistrationPlatform = 'luma' | 'eventbrite' | 'other'

/** Eventbrite's country sites; a host must be one of these or a subdomain. */
const EVENTBRITE_DOMAINS: readonly string[] = [
  'eventbrite.com',
  'eventbrite.it',
  'eventbrite.co.uk',
  'eventbrite.ca',
  'eventbrite.com.au',
  'eventbrite.de',
  'eventbrite.fr',
  'eventbrite.es',
  'eventbrite.ie',
  'eventbrite.nl',
  'eventbrite.pt',
  'eventbrite.com.br',
  'eventbrite.com.mx',
  'eventbrite.co.nz',
  'eventbrite.be',
  'eventbrite.ch',
  'eventbrite.at',
  'eventbrite.se',
  'eventbrite.dk',
  'eventbrite.fi',
  'eventbrite.hk',
  'eventbrite.sg',
  'eventbrite.com.ar',
  'eventbrite.cl',
  'eventbrite.co',
]

function isOnDomain(host: string, domains: readonly string[]): boolean {
  return domains.some((d) => host === d || host.endsWith(`.${d}`))
}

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
  if (isOnDomain(host, ['luma.com', 'lu.ma'])) return 'luma'
  if (isOnDomain(host, EVENTBRITE_DOMAINS)) return 'eventbrite'
  return 'other'
}
