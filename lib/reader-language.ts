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

/** A notice-language choice being saved: the value shown, and what it settles to. */
export interface PendingReaderLanguageChoice {
  value: string
  settled: Promise<string>
}

// Kept here rather than in the menu, which unmounts when it closes: a menu
// reopened while a save is pending must wait for it, so saves land in order.
let pendingChoice: PendingReaderLanguageChoice | null = null

/** The choice being saved, or null when none is. */
export function pendingReaderLanguageChoice(): PendingReaderLanguageChoice | null {
  return pendingChoice
}

/** Whether WordPress answered with the state the save asked for. */
async function holdsAsAsked(
  res: Response,
  asked: { lang: string; chosen: boolean }
): Promise<boolean> {
  if (!res.ok) return false
  const state: unknown = await res.json().catch(() => null)
  if (typeof state !== 'object' || state === null) return false
  const { lang, chosen } = state as Record<string, unknown>
  return lang === asked.lang && chosen === asked.chosen
}

/**
 * Save the reader's notice language ('' follows the browsing language
 * `locale`). Resolves to the value that holds afterwards: `next` once saved,
 * `previous` when the save failed, including a success whose returned state
 * is not the one asked for. While one save is pending, another call starts
 * nothing and gets the pending one.
 */
export function saveReaderLanguageChoice(
  next: string,
  previous: string,
  locale: string
): PendingReaderLanguageChoice {
  if (pendingChoice) return pendingChoice
  const body =
    next === ''
      ? { lang: locale, chosen: false, follow: true }
      : { lang: next, chosen: true }
  const settled = fetch('/api/me/reader-language', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then(async (res) =>
      (await holdsAsAsked(res, { lang: body.lang, chosen: body.chosen }))
        ? next
        : previous
    )
    .catch(() => previous)
    .finally(() => {
      pendingChoice = null
    })
  pendingChoice = { value: next, settled }
  return pendingChoice
}
