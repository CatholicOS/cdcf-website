import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { retryTranslation } from '@/lib/activity-api'
import {
  badRequest,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

/** Queue one language again (administrators; WordPress checks). */
export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, 1024)
  if (!read.ok) return badRequest(read.error)
  const postId = read.value.post_id
  if (!Number.isInteger(postId) || (postId as number) <= 0) {
    return badRequest('invalid_field', 'post_id')
  }
  try {
    return NextResponse.json(await retryTranslation(session, postId as number))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
