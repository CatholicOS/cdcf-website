/** What the route handlers for comments share. */
import { NextResponse } from 'next/server'
import type { Session } from 'next-auth'
import { auth } from '@/lib/auth'
import { ACCOUNT_HEADER } from '@/lib/comments'
import { accountOf } from '@/lib/comments-api'
import { reviewErrorResponse, unauthorized } from '@/lib/review-route'

/** It differs by person, so nothing on the way may keep it. */
export async function answer(work: Promise<unknown>): Promise<NextResponse> {
  try {
    return NextResponse.json(await work, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}

/**
 * Run a signed-in person's request, unless it was made from the view of another
 * account; `work` may refuse it with a response.
 */
export async function signedIn(
  request: Request,
  work: (session: Session) => Promise<NextResponse>
): Promise<NextResponse> {
  const session = await auth()
  const account = accountOf(session)
  if (!session?.user || !account) return unauthorized()
  if (request.headers.get(ACCOUNT_HEADER) !== account)
    return NextResponse.json({ error: 'account_changed' }, { status: 409 })
  return work(session)
}
