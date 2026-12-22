/** SHA-256 hex of the member's identifier; never the identifier itself. */
export async function fingerprint(userKey?: string): Promise<string> {
  if (!userKey) return ''
  try {
    const bytes = new TextEncoder().encode(userKey)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('')
  } catch {
    return ''
  }
}
