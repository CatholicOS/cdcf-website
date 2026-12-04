export type PushState = 'unsupported' | 'disabled' | 'denied' | 'off' | 'on'

const SAVED_AT = 'cdcf_push_saved_at'
const SAVED_FOR = 'cdcf_push_saved_for'
const RESAVE_MS = 24 * 60 * 60 * 1000

/** Bumped by sign-out so a pending enablePush() cannot keep a subscription. */
let generation = 0

export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

function supported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof PushManager !== 'undefined' &&
    typeof Notification !== 'undefined'
  )
}

/** SHA-256 hex of the member's identifier; never the identifier itself. */
async function fingerprint(userKey?: string): Promise<string> {
  if (!userKey) return ''
  try {
    const bytes = new TextEncoder().encode(userKey)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('')
  } catch {
    return ''
  }
}

function remember(on: boolean, savedFor = '') {
  try {
    if (on) {
      localStorage.setItem(SAVED_AT, String(Date.now()))
      localStorage.setItem(SAVED_FOR, savedFor)
    } else {
      localStorage.removeItem(SAVED_AT)
      localStorage.removeItem(SAVED_FOR)
    }
  } catch {
    /* storage unavailable */
  }
}

async function serverKey(): Promise<string> {
  try {
    const res = await fetch('/api/push/key')
    if (!res.ok) return ''
    const body = (await res.json()) as { key?: unknown }
    return typeof body.key === 'string' ? body.key : ''
  } catch {
    return ''
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/')
  return reg ? await reg.pushManager.getSubscription() : null
}

async function save(sub: PushSubscription, lang: string): Promise<boolean> {
  const json = sub.toJSON()
  const res = await fetch('/api/push/subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: sub.endpoint,
      keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
      lang,
    }),
  })
  return res.ok
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported'
  try {
    if ((await serverKey()) === '') return 'disabled'
    if (Notification.permission === 'denied') return 'denied'
    return (await currentSubscription()) ? 'on' : 'off'
  } catch {
    return 'off'
  }
}

const ACTIVATE_TIMEOUT_MS = 10_000

/** Resolves true once the registration has an active worker. */
function whenActive(reg: ServiceWorkerRegistration): Promise<boolean> {
  if (reg.active) return Promise.resolve(true)
  const worker = reg.installing ?? reg.waiting
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ACTIVATE_TIMEOUT_MS)
    const done = (ok: boolean) => {
      clearTimeout(timer)
      resolve(ok)
    }
    if (!worker) return
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') done(true)
      else if (worker.state === 'redundant') done(false)
    })
  })
}

/**
 * Runs `fn` while holding the origin-wide push lock, so enables in several
 * tabs, which share one subscription, never interleave. Without the Web
 * Locks API it runs directly.
 */
function withPushLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks
  return locks?.request ? locks.request('cdcf-push', fn) : fn()
}

export async function enablePush(
  lang: string,
  userKey?: string
): Promise<PushState> {
  if (!supported()) return 'unsupported'
  const started = generation
  try {
    // First, before any other await: iOS needs the user gesture.
    const permission = await Notification.requestPermission()
    if (permission === 'denied') return 'denied'
    if (permission !== 'granted') return 'off'
  } catch {
    return 'off'
  }
  return withPushLock(() => subscribeAndSave(lang, userKey, started))
}

async function subscribeAndSave(
  lang: string,
  userKey: string | undefined,
  started: number
): Promise<PushState> {
  let created: PushSubscription | null = null
  try {
    const key = await serverKey()
    if (key === '') return 'disabled'
    const reg = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
    })
    if (!(await whenActive(reg))) return await pushState()
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
      })
      created = sub
    }
    // Signed out meanwhile: do not keep or save what was just created.
    if (generation !== started) {
      await created?.unsubscribe().catch(() => false)
      return 'off'
    }
    if (!(await save(sub, lang))) {
      await created?.unsubscribe().catch(() => false)
      return 'off'
    }
    remember(true, await fingerprint(userKey))
    return 'on'
  } catch {
    // The save never completed: do not leave a device the server lacks.
    await created?.unsubscribe().catch(() => false)
    return 'off'
  }
}

/** Deletes this device's row and subscription; never throws. */
export async function removeThisDevice(): Promise<void> {
  generation += 1
  try {
    if (!supported()) return
    const sub = await currentSubscription()
    if (!sub) return
    const endpoint = sub.endpoint
    // Stop this device receiving first (local, fast), then tell the server.
    await sub.unsubscribe().catch(() => false)
    try {
      await fetch('/api/push/subscriptions', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      })
    } catch {
      /* best effort */
    }
  } catch {
    /* best effort */
  } finally {
    remember(false)
  }
}

export async function disablePush(): Promise<PushState> {
  await removeThisDevice()
  return pushState()
}

/**
 * Keeps the server row alive: re-saves at most once per 24 hours, and at
 * once when a different member is signed in than the one it was saved for
 * (a shared device).
 */
export async function refreshPushSubscription(
  lang: string,
  userKey?: string
): Promise<void> {
  try {
    if (!supported() || Notification.permission !== 'granted') return
    const sub = await currentSubscription()
    if (!sub) return
    const who = await fingerprint(userKey)
    let saved = 0
    let savedFor = ''
    try {
      saved = Number(localStorage.getItem(SAVED_AT) ?? 0)
      savedFor = localStorage.getItem(SAVED_FOR) ?? ''
    } catch {
      /* storage unavailable: treat as never saved, so re-save */
    }
    const sameMember = who === '' || savedFor === who
    if (sameMember && Date.now() - saved < RESAVE_MS) return
    // Feature switched off server-side: nothing to keep alive.
    if ((await serverKey()) === '') return
    if (await save(sub, lang)) remember(true, who)
  } catch {
    /* best effort */
  }
}
