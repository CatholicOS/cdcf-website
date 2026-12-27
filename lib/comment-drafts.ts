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

/**
 * The text for a new comment, and after it those of answers to comments that
 * can't be answered any more, which are kept with it from now on. Where there is
 * no room for that, they stay where they are.
 */
export function gatherDrafts(owner: DraftOwner, answerable: number[]): string {
  const orphans = orphansOf(owner, answerable)
  if (orphans.length === 0) return readDraft(owner, 0)
  const text = [0, ...orphans]
    .map((id) => readDraft(owner, id))
    .filter(Boolean)
    .join('\n\n')
  if (writeDraft(owner, 0, text))
    for (const id of orphans) writeDraft(owner, id, '')
  return text
}

/** After posting: the text, and answers posted with it, are no longer kept. */
export function dropDrafts(
  owner: DraftOwner,
  replyTo: number,
  answerable: number[],
  posted: string
) {
  writeDraft(owner, replyTo, '')
  for (const id of orphansOf(owner, answerable))
    if (posted.includes(readDraft(owner, id))) writeDraft(owner, id, '')
}
