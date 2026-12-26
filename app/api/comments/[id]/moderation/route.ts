import type { NextRequest } from 'next/server'
import { answer, signedIn } from '@/lib/comment-routes'
import { COMMENT_ACTIONS } from '@/lib/comments'
import { moderateComment } from '@/lib/comments-api'
import { badRequest, parseId, readLimitedJsonObject } from '@/lib/review-route'

export function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return signedIn(request, async (session) => {
    const id = parseId((await params).id)
    if (id === null) return badRequest('invalid_id')
    const read = await readLimitedJsonObject(request, 1024)
    if (!read.ok) return badRequest(read.error)
    const action = COMMENT_ACTIONS.find((a) => a === read.value.action)
    if (!action) return badRequest('invalid_field', 'action')
    return answer(moderateComment(session, id, action))
  })
}
