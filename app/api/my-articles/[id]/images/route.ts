import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { ARTICLE_IMAGE_MAX_BYTES, ARTICLE_IMAGE_TYPES } from '@/lib/my-articles'
import { uploadArticleImage } from '@/lib/my-articles-api'
import {
  badRequest,
  parseId,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

const tooLarge = () =>
  NextResponse.json({ error: 'file_too_large' }, { status: 413 })

/** Upload an image for the cover or the text: multipart `file` and `alt`. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const id = parseId((await params).id)
  if (id === null) return badRequest('invalid_id')
  const session = await auth()
  if (!session?.user) return unauthorized()
  // Refused before it is read; the form around the file is small.
  const declared = Number(request.headers.get('content-length'))
  if (declared > ARTICLE_IMAGE_MAX_BYTES + 16 * 1024) return tooLarge()
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return badRequest('invalid_body')
  }
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0)
    return badRequest('empty_file')
  if (file.size > ARTICLE_IMAGE_MAX_BYTES) return tooLarge()
  if (!ARTICLE_IMAGE_TYPES.includes(file.type))
    return badRequest('unsupported_type')
  const alt = form.get('alt')
  const forward = new FormData()
  forward.append('file', file, file.name)
  forward.append('alt', typeof alt === 'string' ? alt : '')
  try {
    return NextResponse.json(await uploadArticleImage(session, id, forward), {
      status: 201,
    })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
