import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { ARTICLE_BODY_MAX_BYTES, parseArticleSave } from '@/lib/my-articles'
import { deleteMyArticle, saveMyArticle } from '@/lib/my-articles-api'
import {
  badRequest,
  parseId,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

/** Save, and publish, schedule or take back to draft (see ArticleSave). */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const id = parseId((await params).id)
  if (id === null) return badRequest('invalid_id')
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, ARTICLE_BODY_MAX_BYTES)
  if (!read.ok) return badRequest(read.error)
  const save = parseArticleSave(read.value)
  if (typeof save === 'string') return badRequest('invalid_field', save)
  try {
    return NextResponse.json(await saveMyArticle(session, id, save))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}

/** Move a draft that was never public to the trash; `?version=` as last read. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const id = parseId((await params).id)
  if (id === null) return badRequest('invalid_id')
  const session = await auth()
  if (!session?.user) return unauthorized()
  const version = request.nextUrl.searchParams.get('version')
  if (!version) return badRequest('invalid_field', 'version')
  try {
    return NextResponse.json(await deleteMyArticle(session, id, version))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
