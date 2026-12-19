import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { markNotificationsRead } from '@/lib/activity-api'
import {
  badRequest,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

/** At most this many ids per request, as for the review inbox. */
const READ_MAX = 200

function toPayload(
  body: Record<string, unknown>
): { all: true } | { ids: number[] } | null {
  if (body.all === true) return { all: true }
  const ids = body.ids
  if (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= READ_MAX &&
    ids.every((id) => Number.isInteger(id) && (id as number) > 0)
  ) {
    return { ids: ids as number[] }
  }
  return null
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, 16 * 1024)
  if (!read.ok) return badRequest(read.error)
  const payload = toPayload(read.value)
  if (!payload)
    return badRequest('invalid_field', 'all' in read.value ? 'all' : 'ids')
  try {
    return NextResponse.json(await markNotificationsRead(session, payload))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
