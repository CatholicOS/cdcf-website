import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { saveNotificationSettings } from '@/lib/activity-api'
import { parseNotificationSettings } from '@/lib/notification-settings'
import {
  badRequest,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

export async function PUT(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, 4 * 1024)
  if (!read.ok) return badRequest(read.error)
  const settings = parseNotificationSettings(read.value.settings)
  if (!settings) return badRequest('invalid_field', 'settings')
  try {
    return NextResponse.json({
      settings: await saveNotificationSettings(session, settings),
    })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
