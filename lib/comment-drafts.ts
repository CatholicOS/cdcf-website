/**
 * The texts of comments not posted yet, kept in this browser tab. Kept per
 * account, for the next person to sign in here may be another one; an account
 * whose session has expired finds its text again. Storage may be refused.
 */
export interface DraftOwner {
  account: string
  post: number
}

const prefix = ({ account, post }: DraftOwner) =>
  `cdcf_comment_${account}_${post}_`

/** @param replyTo The comment answered, or 0. */
export function readDraft(owner: DraftOwner, replyTo: number): string {
  try {
    return sessionStorage.getItem(prefix(owner) + replyTo) ?? ''
  } catch {
    return ''
  }
}

/** @returns Whether it is kept; if not, only while the page is open. */
export function writeDraft(
  owner: DraftOwner,
  replyTo: number,
  text: string
): boolean {
  const key = prefix(owner) + replyTo
  try {
    if (text) sessionStorage.setItem(key, text)
    else sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

/** The answers kept whose comments can't be answered any more. */
function orphansOf(owner: DraftOwner, answerable: number[]): number[] {
  const start = prefix(owner)
  try {
    return Object.keys(sessionStorage)
      .filter((key) => key.startsWith(start))
      .map((key) => Number(key.slice(start.length)))
      .filter((id) => id > 0 && !answerable.includes(id))
      .sort((a, b) => a - b)
  } catch {
    return []
  }
}

/** Answers whose text is in the form for a new comment, by comment answered. */
export type Gathered = Map<number, string>

/**
 * Keep the text of the form for a new comment, or none once it is posted. The
 * answers gathered in it are then no longer kept by themselves, unless they
 * were written anew.
 */
export function keepNew(owner: DraftOwner, text: string, gathered: Gathered) {
  if (!writeDraft(owner, 0, text)) return
  for (const [id, answer] of gathered)
    if (readDraft(owner, id) === answer) writeDraft(owner, id, '')
  gathered.clear()
}

/**
 * The text for a new comment, and after it those of answers to comments that
 * can't be answered any more, which are kept with it from now on. Where there is
 * no room for that, they stay where they are, and in `gathered`.
 */
export function gatherDrafts(
  owner: DraftOwner,
  answerable: number[]
): { text: string; gathered: Gathered } {
  const gathered: Gathered = new Map(
    orphansOf(owner, answerable).map((id) => [id, readDraft(owner, id)])
  )
  const own = readDraft(owner, 0)
  if (gathered.size === 0) return { text: own, gathered }
  const text = [own, ...gathered.values()].filter(Boolean).join('\n\n')
  keepNew(owner, text, gathered)
  return { text, gathered }
}
