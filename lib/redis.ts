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
  /** Each listener with the function that closes its stream. */
  listeners: Map<Listener, () => void>
  connecting: boolean
  /** SUBSCRIBE has succeeded once on this client. */
  subscribed: boolean
  /** The socket is up (false between an error or end and the next ready). */
  connected: boolean
  waiters: Set<(ready: boolean) => void>
}

// Kept on globalThis so that a reloaded module in development reuses the
// connection instead of opening another.
const KEY = '__cdcfActivitySubscriber'

function state(): Subscriber {
  const g = globalThis as typeof globalThis & { [KEY]?: Subscriber }
  g[KEY] ??= {
    listeners: new Map(),
    connecting: false,
    subscribed: false,
    connected: false,
    waiters: new Set(),
  }
  return g[KEY]
}

export function isActivityConfigured(): boolean {
  return Boolean(process.env.REDIS_URL)
}

function isReady(s: Subscriber): boolean {
  return s.subscribed && s.connected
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
  for (const listener of [...state().listeners.keys()]) {
    try {
      listener(event)
    } catch {
      // One closed stream must not keep the event from the others.
    }
  }
}

function becameReady(s: Subscriber): void {
  if (!isReady(s)) return
  for (const resolve of [...s.waiters]) resolve(true)
}

/**
 * The connection is gone, so events may be missed from now on: close every
 * open stream, so that browsers reconnect to a fresh snapshot (or fall back
 * to polling while Redis stays down).
 */
function lost(s: Subscriber): void {
  s.connected = false
  const closes = [...s.listeners.values()]
  s.listeners.clear()
  for (const close of closes) {
    try {
      close()
    } catch {
      // Already closed.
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
    lost(s)
    if (reported) return
    reported = true
    console.error(`[activity] Redis subscriber: ${err.message}`)
  })
  client.on('end', () => lost(s))
  client.on('ready', () => {
    reported = false
    s.connected = true
    becameReady(s)
  })
  client
    .connect()
    .then(() => client.subscribe(ACTIVITY_CHANNEL, dispatch))
    .then(() => {
      s.connected = true
      s.subscribed = true
      becameReady(s)
    })
    .catch((err: unknown) => {
      // Refused (a missing ACL permission, say): close it, so that the
      // next stream tries again with a new connection.
      console.error('[activity] Redis subscriber stopped:', err)
      s.connecting = false
      s.subscribed = false
      lost(s)
      if (client.isOpen) client.destroy()
    })
}

/**
 * Whether the channel is subscribed, waiting at most `timeoutMs` for it.
 * Connects on first use; false at once without `REDIS_URL`.
 */
export function whenActivityReady(timeoutMs: number): Promise<boolean> {
  if (!isActivityConfigured()) return Promise.resolve(false)
  const s = state()
  connect(s)
  if (isReady(s)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = (ready: boolean) => {
      clearTimeout(timer)
      s.waiters.delete(done)
      resolve(ready)
    }
    const timer = setTimeout(() => done(false), timeoutMs)
    s.waiters.add(done)
  })
}

/**
 * Call `listener` with every valid event on the activity channel until the
 * returned function is called. When the connection to Redis is lost the
 * listener is removed and `onClose` is called instead.
 */
export function subscribeActivity(
  listener: Listener,
  onClose: () => void = () => {}
): () => void {
  const s = state()
  s.listeners.set(listener, onClose)
  connect(s)
  return () => {
    s.listeners.delete(listener)
  }
}
