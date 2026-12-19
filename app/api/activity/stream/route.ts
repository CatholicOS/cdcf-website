import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import {
  canSee,
  forViewer,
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
/**
 * Frames a reader may leave unread. A stalled browser or proxy beyond this
 * is dropped with its backlog, so that it cannot grow the shared process;
 * the browser reconnects and starts again from a snapshot.
 */
const BACKLOG_MAX = 1_000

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
  // Past BUFFER_MAX the buffer can no longer be trusted (a completion may
  // have been dropped): the stream is refused and the browser falls back
  // to a fresh snapshot.
  let overflowed = false
  let close: (() => void) | null = null
  const unsubscribe = subscribeActivity(
    (event) => {
      if (deliver) {
        deliver(event)
        return
      }
      if (overflowed) return
      buffered.push(event)
      if (buffered.length > BUFFER_MAX) {
        overflowed = true
        buffered.length = 0
      }
    },
    () => {
      if (close) close()
      else lostEarly = true
    }
  )

  // Until the stream exists, leaving only releases the subscription; the
  // stream's own stop() takes over once it starts.
  let released = false
  const release = () => {
    if (released) return
    released = true
    unsubscribe()
    request.signal.removeEventListener('abort', onAbort)
  }
  let stop = release
  const onAbort = () => stop()
  if (request.signal.aborted) release()
  else request.signal.addEventListener('abort', onAbort)

  let snapshot: ActivitySnapshot
  try {
    snapshot = await fetchActivity(session, request.signal)
  } catch (err) {
    release()
    if (request.signal.aborted) return new Response(null, { status: 499 })
    return reviewErrorResponse(err)
  }
  if (request.signal.aborted) {
    release()
    return new Response(null, { status: 499 })
  }
  // Nothing to show: 204 tells EventSource not to reconnect.
  if (snapshot.role === 'none') {
    release()
    return new Response(null, { status: 204 })
  }
  if (lostEarly || overflowed) {
    release()
    return unavailable()
  }

  const scope: ActivityScope = { role: snapshot.role, userId: snapshot.userId }
  const encoder = new TextEncoder()

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let id = 0
      let closed = false
      const write = (text: string) => {
        if (closed) return
        // One frame per chunk: desiredSize is 1 less the unread frames, so
        // this refuses the frame that would go past BACKLOG_MAX.
        if (1 - (controller.desiredSize ?? 1) >= BACKLOG_MAX) {
          closed = true
          release()
          clearInterval(timer)
          controller.error(new Error('reader_too_slow'))
          return
        }
        try {
          controller.enqueue(encoder.encode(text))
        } catch {
          stop()
        }
      }
      const send = (event: ActivityEvent) => {
        if (canSee(scope, event)) write(sseFrame(++id, forViewer(scope, event)))
      }
      const timer = setInterval(() => write(': ping\n\n'), PING_MS)
      stop = () => {
        if (closed) return
        closed = true
        release()
        clearInterval(timer)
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
      // (a step overwriting a completed language). Notices are not in the
      // snapshot, so every one is passed on: the bell refreshes on them.
      for (const event of buffered.splice(0)) {
        if (event.type === 'notice' || event.at >= snapshot.generatedAt) {
          send(event)
        }
      }
      deliver = send
      if (request.signal.aborted) stop()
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
