/**
 * A WordPress media URL with its percent-escapes decoded, so `next/image`
 * does not encode them a second time. `decodeURIComponent` throws a URIError
 * on a malformed escape (a filename with a bare `%`, say), which would fail
 * the whole page render; such a URL is returned as given instead.
 */
export function decodeUrl(url: string): string {
  try {
    return decodeURIComponent(url)
  } catch {
    return url
  }
}
