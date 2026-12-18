import 'server-only'
import { createClient } from 'redis'
import { parseActivityEvent, type ActivityEvent } from '@/lib/activity'

/**
 * The website's only Redis connection: one subscriber per server process to
 * the activity channel, fanned out in memory to the open streams. The
 * `REDIS_URL` user may only subscribe to this channel (see
 * docs/translation-activity.md), so the client is set up to need nothing
 * else: RESP2 authenticates with `AUTH` instead of `HELLO`, and the
 * `CLIENT SETINFO` handshake is left out.
 */
export const ACTIVITY_CHANNEL = 'cdcf:activity'

type Listener = (event: ActivityEvent) => void

interface Subscriber {
  listeners: Set<Listener>
  connecting: boolean
}

// Kept on globalThis so that a reloaded module in development reuses the
// connection instead of opening another.
const KEY = '__cdcfActivitySubscriber'

function state(): Subscriber {
  const g = globalThis as typeof globalThis & { [KEY]?: Subscriber }
  g[KEY] ??= { listeners: new Set(), connecting: false }
  return g[KEY]
}

export function isActivityConfigured(): boolean {
  return Boolean(process.env.REDIS_URL)
}

function dispatch(message: string): void {
  let raw: unknown
  try {
    raw = JSON.parse(message)
  } catch {
    return
  }
  const event = parseActivityEvent(raw)
  if (!event) return
  for (const listener of [...state().listeners]) {
    try {
      listener(event)
    } catch {
      // One closed stream must not keep the event from the others.
    }
  }
}

function connect(s: Subscriber): void {
  const url = process.env.REDIS_URL
  if (s.connecting || !url) return
  s.connecting = true
  const client = createClient({ url, RESP: 2, disableClientInfo: true })
  // node-redis reconnects by itself (and subscribes again); without an
  // error listener a lost connection would crash the process. Report the
  // first error of each outage only.
  let reported = false
  client.on('error', (err: Error) => {
    if (reported) return
    reported = true
    console.error(`[activity] Redis subscriber: ${err.message}`)
  })
  client.on('ready', () => {
    reported = false
  })
  client
    .connect()
    .then(() => client.subscribe(ACTIVITY_CHANNEL, dispatch))
    .catch((err: unknown) => {
      // Refused (a missing ACL permission, say): close it, so that the
      // next stream tries again with a new connection.
      console.error('[activity] Redis subscriber stopped:', err)
      if (client.isOpen) client.destroy()
      s.connecting = false
    })
}

/**
 * Call `listener` with every valid event on the activity channel until the
 * returned function is called. Connects on first use.
 */
export function subscribeActivity(listener: Listener): () => void {
  const s = state()
  s.listeners.add(listener)
  connect(s)
  return () => {
    s.listeners.delete(listener)
  }
}
