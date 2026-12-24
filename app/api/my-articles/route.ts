import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { createMyArticle } from '@/lib/my-articles-api'
import {
  badRequest,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'
import { locales } from '@/src/i18n/routing'

/** A new draft in `{ lang }`. */
export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, 1024)
  if (!read.ok) return badRequest(read.error)
  const lang = locales.find((l) => l === read.value.lang)
  if (!lang) return badRequest('invalid_field', 'lang')
  try {
    return NextResponse.json(await createMyArticle(session, lang), {
      status: 201,
    })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
