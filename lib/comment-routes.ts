/** What the route handlers for comments share. */
import { NextResponse } from 'next/server'
import type { Session } from 'next-auth'
import { auth } from '@/lib/auth'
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

/** Run a signed-in person's request; `work` may refuse it with a response. */
export async function signedIn(
  work: (session: Session) => Promise<NextResponse>
): Promise<NextResponse> {
  const session = await auth()
  return session?.user ? work(session) : unauthorized()
}
