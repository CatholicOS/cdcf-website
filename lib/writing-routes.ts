/**
 * The route handlers shared by /api/my-articles and /api/my-events. Each
 * checks the session and the request; WordPress decides about the rest.
 */
import type { Session } from 'next-auth'
import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import {
  ARTICLE_BODY_MAX_BYTES,
  ARTICLE_IMAGE_MAX_BYTES,
  ARTICLE_IMAGE_TYPES,
} from '@/lib/my-articles'
import {
  badRequest,
  parseId,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'
import { startPreview } from '@/lib/start-preview'
import { locales } from '@/src/i18n/routing'

type Context = { params: Promise<{ id: string }> }

const tooLarge = () =>
  NextResponse.json({ error: 'file_too_large' }, { status: 413 })

/** WordPress's answer, or its refusal. */
async function answer(
  request: () => Promise<unknown>,
  status = 200
): Promise<NextResponse> {
  try {
    return NextResponse.json(await request(), { status })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}

/** The id in the address and the session, or the response to send instead. */
async function signedIn(
  params: Context['params']
): Promise<{ id: number; session: Session } | NextResponse> {
  const id = parseId((await params).id)
  if (id === null) return badRequest('invalid_id')
  const session = await auth()
  return session?.user ? { id, session } : unauthorized()
}

/** POST: a new draft in `{ lang }`. */
export function createRoute(
  create: (session: Session, lang: string) => Promise<unknown>
) {
  return async (request: NextRequest) => {
    const session = await auth()
    if (!session?.user) return unauthorized()
    const read = await readLimitedJsonObject(request, 1024)
    if (!read.ok) return badRequest(read.error)
    const lang = locales.find((l) => l === read.value.lang)
    if (!lang) return badRequest('invalid_field', 'lang')
    return answer(() => create(session, lang), 201)
  }
}

/** PATCH: save; `parse` answers the name of a field that is wrong. */
export function saveRoute<Save extends object>(
  parse: (body: Record<string, unknown>) => Save | string,
  save: (session: Session, id: number, save: Save) => Promise<unknown>
) {
  return async (request: NextRequest, { params }: Context) => {
    const who = await signedIn(params)
    if (who instanceof NextResponse) return who
    const read = await readLimitedJsonObject(request, ARTICLE_BODY_MAX_BYTES)
    if (!read.ok) return badRequest(read.error)
    const parsed = parse(read.value)
    if (typeof parsed === 'string') return badRequest('invalid_field', parsed)
    return answer(() => save(who.session, who.id, parsed))
  }
}

/** DELETE: a draft that was never public; `?version=` as last read. */
export function deleteRoute(
  remove: (session: Session, id: number, version: string) => Promise<unknown>
) {
  return async (request: NextRequest, { params }: Context) => {
    const who = await signedIn(params)
    if (who instanceof NextResponse) return who
    const version = request.nextUrl.searchParams.get('version')
    if (!version) return badRequest('invalid_field', 'version')
    return answer(() => remove(who.session, who.id, version))
  }
}

/** POST: an image for the cover or the text, multipart `file` and `alt`. */
export function imageRoute(
  upload: (session: Session, id: number, form: FormData) => Promise<unknown>
) {
  return async (request: NextRequest, { params }: Context) => {
    const who = await signedIn(params)
    if (who instanceof NextResponse) return who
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
    return answer(() => upload(who.session, who.id, forward), 201)
  }
}

/**
 * GET: show the caller their own unpublished work as readers will see it.
 * Like /api/preview, but WordPress confirms that they may edit it, so no
 * preview secret reaches the browser.
 */
export function previewRoute(
  type: 'post' | 'event',
  read: (session: Session, id: number) => Promise<{ lang: string }>
) {
  return async (_request: Request, { params }: Context) => {
    const who = await signedIn(params)
    if (who instanceof NextResponse) return who
    let lang: string
    try {
      lang = (await read(who.session, who.id)).lang
    } catch (err) {
      return reviewErrorResponse(err)
    }
    return startPreview({ id: who.id, type, lang })
  }
}

/**
 * GET: whether the account menu offers them. Decoration only: every failure,
 * a refusal included, answers `{ writer: false }`.
 */
export function checkRoute(list: (session: Session) => Promise<unknown>) {
  return async () => {
    const session = await auth()
    if (!session?.user) return NextResponse.json({ writer: false })
    try {
      await list(session)
      return NextResponse.json({ writer: true })
    } catch {
      return NextResponse.json({ writer: false })
    }
  }
}
