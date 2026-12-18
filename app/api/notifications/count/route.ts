import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { fetchNotificationCount } from '@/lib/activity-api'
import { reviewErrorResponse, unauthorized } from '@/lib/review-route'

export async function GET() {
  const session = await auth()
  if (!session?.user) return unauthorized()
  try {
    return NextResponse.json(await fetchNotificationCount(session))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
