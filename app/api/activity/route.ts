import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { fetchActivity } from '@/lib/activity-api'
import { reviewErrorResponse, unauthorized } from '@/lib/review-route'

/** The caller's activity snapshot: the indicator's fallback to the stream. */
export async function GET() {
  const session = await auth()
  if (!session?.user) return unauthorized()
  try {
    return NextResponse.json(await fetchActivity(session), {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
