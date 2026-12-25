import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { removeNotifications } from '@/lib/activity-api'
import {
  badRequest,
  parseIdList,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, 16 * 1024)
  if (!read.ok) return badRequest(read.error)
  const ids = parseIdList(read.value.ids)
  if (!ids) return badRequest('invalid_field', 'ids')
  try {
    return NextResponse.json(await removeNotifications(session, ids))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
