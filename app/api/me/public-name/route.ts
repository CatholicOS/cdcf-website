import type { NextRequest } from 'next/server'
import { answer, signedIn } from '@/lib/comment-routes'
import { setPublicName } from '@/lib/comments-api'
import { badRequest, readLimitedJsonObject } from '@/lib/review-route'

/** The name shown with one's comments, for an account named by its email address. */
export function PUT(request: NextRequest) {
  return signedIn(request, async (session) => {
    const read = await readLimitedJsonObject(request, 4 * 1024)
    if (!read.ok) return badRequest(read.error)
    const { name } = read.value
    if (typeof name !== 'string') return badRequest('invalid_field', 'name')
    return answer(setPublicName(session, name))
  })
}
