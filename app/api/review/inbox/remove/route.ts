import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { removeInboxItems } from '@/lib/review-api'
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
  const ids = parseIdList(read.value.event_ids)
  if (!ids) return badRequest('invalid_field', 'event_ids')
  try {
    return NextResponse.json(await removeInboxItems(session, ids))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
