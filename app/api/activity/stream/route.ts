import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import {
  canSee,
  sseFrame,
  type ActivityEvent,
  type ActivityScope,
  type ActivitySnapshot,
} from '@/lib/activity'
import { fetchActivity } from '@/lib/activity-api'
import {
  isActivityConfigured,
  subscribeActivity,
  whenActivityReady,
} from '@/lib/redis'
import { reviewErrorResponse, unauthorized } from '@/lib/review-route'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PING_MS = 25_000
/** How long a stream waits for the shared Redis subscriber. */
const READY_MS = 2_000
/** Events kept while the snapshot is fetched; older ones are dropped. */
const BUFFER_MAX = 1_000

function unavailable(): NextResponse {
  return NextResponse.json({ error: 'stream_unavailable' }, { status: 503 })
}

/**
 * Server-Sent Events: the caller's snapshot, then each activity event they
 * may see, as it is published to Redis. Missed events are not replayed; a
 * reconnecting browser gets a fresh snapshot. The stream closes when the
 * subscriber loses Redis, so the browser reconnects or falls back.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) return unauthorized()
  if (!isActivityConfigured() || !(await whenActivityReady(READY_MS))) {
    return unavailable()
  }

  // Subscribe before reading the snapshot, so that nothing published while
  // WordPress answers is lost; the ones it already reflects are dropped
  // when the buffer is flushed.
  const buffered: ActivityEvent[] = []
  let deliver: ((event: ActivityEvent) => void) | null = null
  let lostEarly = false
  let close: (() => void) | null = null
  const unsubscribe = subscribeActivity(
    (event) => {
      if (deliver) {
        deliver(event)
        return
      }
      buffered.push(event)
      if (buffered.length > BUFFER_MAX) buffered.shift()
    },
    () => {
      if (close) close()
      else lostEarly = true
    }
  )

  let snapshot: ActivitySnapshot
  try {
    snapshot = await fetchActivity(session)
  } catch (err) {
    unsubscribe()
    return reviewErrorResponse(err)
  }
  // Nothing to show: 204 tells EventSource not to reconnect.
  if (snapshot.role === 'none') {
    unsubscribe()
    return new Response(null, { status: 204 })
  }
  if (lostEarly) return unavailable()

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
      const send = (event: ActivityEvent) => {
        if (canSee(scope, event)) write(sseFrame(++id, event))
      }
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
      close = stop

      write(sseFrame(++id, snapshot, 'snapshot'))
      // Buffered events published before WordPress began reading the
      // snapshot are already in it; applied after it they would undo it
      // (a step overwriting a completed language).
      for (const event of buffered.splice(0)) {
        if (event.at >= snapshot.generatedAt) send(event)
      }
      deliver = send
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
