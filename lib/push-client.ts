export type PushState = 'unsupported' | 'disabled' | 'denied' | 'off' | 'on'

const SAVED_AT = 'cdcf_push_saved_at'
const RESAVE_MS = 24 * 60 * 60 * 1000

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

function remember(on: boolean) {
  try {
    if (on) localStorage.setItem(SAVED_AT, String(Date.now()))
    else localStorage.removeItem(SAVED_AT)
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

export async function enablePush(lang: string): Promise<PushState> {
  if (!supported()) return 'unsupported'
  try {
    // First, before any network await: iOS needs the user gesture.
    const permission = await Notification.requestPermission()
    if (permission === 'denied') return 'denied'
    if (permission !== 'granted') return 'off'
    const key = await serverKey()
    if (key === '') return 'disabled'
    const reg = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
    })
    if (!(await whenActive(reg))) return await pushState()
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
      }))
    if (!(await save(sub, lang))) {
      await sub.unsubscribe().catch(() => false)
      return 'off'
    }
    remember(true)
    return 'on'
  } catch {
    return 'off'
  }
}

/** Deletes this device's row and subscription; never throws. */
export async function removeThisDevice(): Promise<void> {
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

/** Keeps the server row alive: re-saves at most once per 24 hours. */
export async function refreshPushSubscription(lang: string): Promise<void> {
  try {
    if (!supported() || Notification.permission !== 'granted') return
    const sub = await currentSubscription()
    if (!sub) return
    const saved = Number(localStorage.getItem(SAVED_AT) ?? 0)
    if (Date.now() - saved < RESAVE_MS) return
    if (await save(sub, lang)) remember(true)
  } catch {
    /* best effort */
  }
}
