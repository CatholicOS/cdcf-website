import type { NextRequest } from 'next/server'
import { answer, signedIn } from '@/lib/comment-routes'
import { deleteComment } from '@/lib/comments-api'
import { badRequest, parseId } from '@/lib/review-route'

export function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return signedIn(request, async (session) => {
    const id = parseId((await params).id)
    if (id === null) return badRequest('invalid_id')
    return answer(deleteComment(session, id))
  })
}
