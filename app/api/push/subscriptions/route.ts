import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import {
  deletePushSubscription,
  savePushSubscription,
  type PushSubscriptionPayload,
} from '@/lib/review-api'
import {
  badRequest,
  readLimitedJsonObject,
  reviewErrorResponse,
  unauthorized,
} from '@/lib/review-route'

const MAX_BODY = 8 * 1024

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function toSubscription(
  body: Record<string, unknown>
): PushSubscriptionPayload | string {
  const keys = body.keys as Record<string, unknown> | null | undefined
  if (!nonEmpty(body.endpoint)) return 'endpoint'
  if (!keys || typeof keys !== 'object' || !nonEmpty(keys.p256dh)) return 'keys'
  if (!nonEmpty(keys.auth)) return 'keys'
  return {
    endpoint: body.endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    lang: typeof body.lang === 'string' ? body.lang : '',
  }
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, MAX_BODY)
  if (!read.ok) return badRequest(read.error)
  const payload = toSubscription(read.value)
  if (typeof payload === 'string') return badRequest('invalid_field', payload)
  try {
    return NextResponse.json(await savePushSubscription(session, payload), {
      status: 201,
    })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}

export async function DELETE(request: NextRequest) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  const read = await readLimitedJsonObject(request, MAX_BODY)
  if (!read.ok) return badRequest(read.error)
  if (!nonEmpty(read.value.endpoint))
    return badRequest('invalid_field', 'endpoint')
  try {
    return NextResponse.json(
      await deletePushSubscription(session, read.value.endpoint)
    )
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
