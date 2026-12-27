import type { NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { answer, signedIn } from '@/lib/comment-routes'
import { COMMENT_MAX, commentLength } from '@/lib/comments'
import { fetchConversation, writeComment } from '@/lib/comments-api'
import { badRequest, parseId, readLimitedJsonObject } from '@/lib/review-route'

type Context = { params: Promise<{ id: string }> }

/** The conversation on an article, by the id of any of its versions. */
export async function GET(_request: NextRequest, { params }: Context) {
  const id = parseId((await params).id)
  if (id === null) return badRequest('invalid_id')
  return answer(fetchConversation(await auth(), id))
}

export function POST(request: NextRequest, { params }: Context) {
  return signedIn(request, async (session) => {
    const id = parseId((await params).id)
    if (id === null) return badRequest('invalid_id')
    const read = await readLimitedJsonObject(request, 32 * 1024)
    if (!read.ok) return badRequest(read.error)
    const { text, reply_to = 0 } = read.value
    if (typeof text !== 'string') return badRequest('invalid_field', 'text')
    if (commentLength(text) > COMMENT_MAX) return badRequest('comment_too_long')
    if (!Number.isSafeInteger(reply_to) || (reply_to as number) < 0)
      return badRequest('invalid_field', 'reply_to')
    return answer(
      writeComment(session, id, { text, reply_to: reply_to as number })
    )
  })
}
