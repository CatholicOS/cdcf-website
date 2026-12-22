import { fingerprint } from '@/lib/user-fingerprint'

const SENT = 'cdcf_reader_lang_sent'

/**
 * How long a sent language is not sent again. The marker only says what this
 * browser last sent: another device may have recorded another language since,
 * so it expires rather than standing for the server's value.
 */
export const SENT_LIFETIME_MS = 60 * 60 * 1000

/**
 * Tells the website which language the signed-in reader browses in, at most
 * once an hour per member and language (a browse never overwrites a language
 * they chose; WordPress enforces that). Never throws; a failed request is
 * retried by the next call.
 */
export async function recordBrowsingLanguage(
  locale: string,
  userKey?: string
): Promise<void> {
  try {
    const marker = `${await fingerprint(userKey)}:${locale}`
    try {
      const [sent, at] = (localStorage.getItem(SENT) ?? '').split('|')
      const age = Date.now() - Number(at)
      if (sent === marker && age >= 0 && age < SENT_LIFETIME_MS) return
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
      localStorage.setItem(SENT, `${marker}|${Date.now()}`)
    } catch {
      /* storage unavailable: it will be sent again */
    }
  } catch {
    /* best effort */
  }
}
