import { cookies, draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { fetchMyArticle } from '@/lib/my-articles-api'
import {
  badRequest,
  parseId,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'
import {
  PREVIEW_COOKIE,
  PREVIEW_MAX_AGE,
  serializePreviewCookie,
} from '@/lib/wordpress/preview'

/**
 * Show the caller their own unpublished article as readers will see it.
 * Like /api/preview, but WordPress confirms that the article is theirs, so
 * no preview secret reaches the browser.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const id = parseId((await params).id)
  if (id === null) return badRequest('invalid_id')
  const session = await auth()
  if (!session?.user) return unauthorized()
  let lang: string
  try {
    lang = (await fetchMyArticle(session, id)).lang
  } catch (err) {
    return reviewErrorResponse(err)
  }
  const draft = await draftMode()
  draft.enable()
  const jar = await cookies()
  jar.set(
    PREVIEW_COOKIE,
    serializePreviewCookie({ id, type: 'post', slug: '' }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: PREVIEW_MAX_AGE,
    }
  )
  redirect(`${lang && lang !== 'en' ? `/${lang}` : ''}/blog/${id}`)
}
