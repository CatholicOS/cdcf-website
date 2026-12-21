import { fingerprint } from '@/lib/user-fingerprint'

const SENT = 'cdcf_reader_lang_sent'

/**
 * Tells the website which language the signed-in reader browses in, once per
 * member and language (a browse never overwrites a language they chose).
 * Never throws; a failed request is retried by the next call.
 */
export async function recordBrowsingLanguage(
  locale: string,
  userKey?: string
): Promise<void> {
  try {
    const marker = `${await fingerprint(userKey)}:${locale}`
    try {
      if (localStorage.getItem(SENT) === marker) return
    } catch {
      /* storage unavailable: send */
    }
    const res = await fetch('/api/me/reader-language', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: locale, chosen: false }),
    })
    if (!res.ok) return
    try {
      localStorage.setItem(SENT, marker)
    } catch {
      /* storage unavailable: it will be sent again */
    }
  } catch {
    /* best effort */
  }
}
