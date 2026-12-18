import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import {
  canSee,
  sseFrame,
  type ActivityScope,
  type ActivitySnapshot,
} from '@/lib/activity'
import { fetchActivity } from '@/lib/activity-api'
import { isActivityConfigured, subscribeActivity } from '@/lib/redis'
import { reviewErrorResponse, unauthorized } from '@/lib/review-route'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PING_MS = 25_000

/**
 * Server-Sent Events: the caller's snapshot, then each activity event they
 * may see, as it is published to Redis. Missed events are not replayed; a
 * reconnecting browser gets a fresh snapshot.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  if (!isActivityConfigured()) {
    return NextResponse.json({ error: 'stream_unavailable' }, { status: 503 })
  }

  let snapshot: ActivitySnapshot
  try {
    snapshot = await fetchActivity(session)
  } catch (err) {
    return reviewErrorResponse(err)
  }
  // Nothing to show: 204 tells EventSource not to reconnect.
  if (snapshot.role === 'none') return new Response(null, { status: 204 })

  const scope: ActivityScope = { role: snapshot.role, userId: snapshot.userId }
  const encoder = new TextEncoder()
  let stop = () => {}

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let id = 0
      let closed = false
      const write = (text: string) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(text))
        } catch {
          stop()
        }
      }
      const unsubscribe = subscribeActivity((event) => {
        if (canSee(scope, event)) write(sseFrame(++id, event))
      })
      const timer = setInterval(() => write(': ping\n\n'), PING_MS)
      stop = () => {
        if (closed) return
        closed = true
        unsubscribe()
        clearInterval(timer)
        request.signal.removeEventListener('abort', stop)
        try {
          controller.close()
        } catch {
          // Already cancelled by the reader.
        }
      }

      write(sseFrame(++id, snapshot, 'snapshot'))
      if (request.signal.aborted) stop()
      else request.signal.addEventListener('abort', stop)
    },
    cancel() {
      stop()
    },
  })

  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
