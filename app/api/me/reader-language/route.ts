import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { fetchReaderLanguage, saveReaderLanguage } from '@/lib/activity-api'
import {
  badRequest,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

export async function GET() {
  const session = await auth()
  if (!session?.user) return unauthorized()
  try {
    return NextResponse.json(await fetchReaderLanguage(session))
  } catch (err) {
    return reviewErrorResponse(err)
  }
}

export async function PUT(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, 1024)
  if (!read.ok) return badRequest(read.error)
  const { lang, chosen, follow } = read.value
  if (typeof lang !== 'string' || lang === '') {
    return badRequest('invalid_field', 'lang')
  }
  try {
    return NextResponse.json(
      await saveReaderLanguage(session, {
        lang,
        chosen: chosen === true,
        follow: follow === true,
      })
    )
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
