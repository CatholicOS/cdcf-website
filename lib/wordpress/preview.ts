import { createHmac } from 'node:crypto'
import { cookies, draftMode } from 'next/headers'
import { secretMatches } from '@/lib/secret'

/**
 * httpOnly cookie set by /api/preview alongside Next.js draft mode. It carries
 * which post the preview link targeted so the page routes can fetch it by
 * database id (drafts have no usable slug yet) and scope preview rendering to
 * the intended target rather than hijacking every route while draft mode is on.
 *
 * It is signed: draft mode itself names no post, and authors may preview their
 * own articles (/api/my-articles/{id}/preview), so an editable cookie would let
 * them read every draft on the site.
 */
export const PREVIEW_COOKIE = 'cdcf_preview'

/** How long a preview lasts, in seconds; the signature enforces it. */
export const PREVIEW_MAX_AGE = 60 * 60

/**
 * Signed with AUTH_SECRET, which never leaves the server; WP_PREVIEW_SECRET
 * reaches browsers in preview URLs. Null without it: no preview at all.
 */
function sign(payload: string): string | null {
  const key = process.env.AUTH_SECRET
  if (!key) return null
  return createHmac('sha256', key)
    .update(`${PREVIEW_COOKIE}:${payload}`)
    .digest('base64url')
}

export interface PreviewTarget {
  id: number
  type: string
  slug: string
}

/**
 * Returns the active preview target, or null when not in a preview session.
 * Draft mode and the target cookie are set together by /api/preview, so both
 * must be present.
 */
export async function getPreviewTarget(): Promise<PreviewTarget | null> {
  const { isEnabled } = await draftMode()
  if (!isEnabled) return null

  const raw = (await cookies()).get(PREVIEW_COOKIE)?.value
  if (!raw) return null

  const dot = raw.lastIndexOf('.')
  const payload = raw.slice(0, Math.max(dot, 0))
  if (!secretMatches(raw.slice(dot + 1), sign(payload) ?? undefined))
    return null

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as {
      expires?: unknown
      id?: unknown
      type?: unknown
      slug?: unknown
    }
    if (!(Number(parsed.expires) > Date.now())) return null
    const id = Number(parsed.id)
    if (!Number.isInteger(id) || id <= 0 || typeof parsed.type !== 'string') {
      return null
    }
    return {
      id,
      type: parsed.type,
      slug: typeof parsed.slug === 'string' ? parsed.slug : '',
    }
  } catch (error) {
    // A truncated/tampered cookie shouldn't crash; log so a serialization
    // regression is visible rather than silently exiting preview.
    console.error('Malformed preview cookie:', error)
    return null
  }
}

/** Serialize a preview target for the cookie. Sole writer counterpart to
 *  getPreviewTarget's reader, so the cookie shape has one owner. */
export function serializePreviewCookie(target: PreviewTarget): string {
  const payload = Buffer.from(
    JSON.stringify({
      id: target.id,
      type: target.type,
      slug: target.slug,
      expires: Date.now() + PREVIEW_MAX_AGE * 1000,
    })
  ).toString('base64url')
  const signature = sign(payload)
  if (!signature) {
    console.error('Preview needs AUTH_SECRET to sign its cookie.')
  }
  return `${payload}.${signature ?? ''}`
}

/**
 * True when the requested route slug refers to the previewed post. New drafts
 * have no slug yet, so /api/preview falls back to the numeric id as the URL
 * segment — hence matching either the stored slug or the id.
 */
export function previewMatchesSlug(
  target: PreviewTarget,
  slug: string
): boolean {
  return slug === target.slug || slug === String(target.id)
}

/**
 * The id of the draft to render at this route, or null when the request is
 * not a preview of a `type` post at `slug`. Type is matched strictly: a
 * numeric slug like /1593 must not match another CPT's preview by id.
 * Shared by the page bodies and their generateMetadata, so both always
 * agree on whether the draft is shown.
 */
export async function activePreviewId(
  type: string,
  slug: string
): Promise<number | null> {
  const target = await getPreviewTarget()
  return target?.type === type && previewMatchesSlug(target, slug)
    ? target.id
    : null
}
