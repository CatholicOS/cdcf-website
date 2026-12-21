export type PushState = 'unsupported' | 'disabled' | 'denied' | 'off' | 'on'

const SAVED_AT = 'cdcf_push_saved_at'
const SAVED_FOR = 'cdcf_push_saved_for'
const RESAVE_MS = 24 * 60 * 60 * 1000
/**
 * Fingerprint of the member who turned phone notifications on here. Signing
 * out keeps it, so that the same member signing in again gets them back;
 * turning the switch off removes it.
 */
const WANTED_BY = 'cdcf_push_wanted_by'

/** Bumped by sign-out so a pending enablePush() cannot keep a subscription. */
let generation = 0

/** Fired on window when this device was subscribed again without a tap. */
export const PUSH_CHANGED_EVENT = 'cdcf-push-changed'

/**
 * Tells the other tabs of this site that the device was removed (sign-out
 * or Off): each bumps its generation, so an enable or restoration under way
 * there removes what it subscribes instead of keeping it.
 */
const tabs: BroadcastChannel | null =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('cdcf-push')
    : null
tabs?.addEventListener('message', (event) => {
  if (event.data === 'removed') generation += 1
})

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

function setWantedBy(who: string) {
  try {
    if (who) localStorage.setItem(WANTED_BY, who)
    else localStorage.removeItem(WANTED_BY)
  } catch {
    /* storage unavailable */
  }
}

/** Whether this member turned notifications on here and no longer has them. */
async function wantedBy(userKey?: string): Promise<boolean> {
  const who = await fingerprint(userKey)
  if (who === '') return false
  try {
    return localStorage.getItem(WANTED_BY) === who
  } catch {
    return false
  }
}

/**
 * True when the signed-in member turned phone notifications on here, signing
 * out turned them off, and the browser would not turn them on again without
 * a tap (iPhone): the switch then offers to.
 */
export async function pushResumable(userKey?: string): Promise<boolean> {
  try {
    if (!supported() || Notification.permission === 'denied') return false
    if (await currentSubscription()) return false
    return await wantedBy(userKey)
  } catch {
    return false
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
    const who = await fingerprint(userKey)
    // Switched off or signed out while saving: the save landed after the
    // removal, so remove this device again rather than keep it.
    if (generation !== started) {
      await sub.unsubscribe().catch(() => false)
      await deleteOnServer(sub.endpoint)
      return 'off'
    }
    remember(true, who)
    if (who) setWantedBy(who)
    return 'on'
  } catch {
    // The save never completed: do not leave a device the server lacks.
    await created?.unsubscribe().catch(() => false)
    return 'off'
  }
}

async function deleteOnServer(endpoint: string): Promise<void> {
  try {
    await fetch('/api/push/subscriptions', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    })
  } catch {
    /* best effort */
  }
}

/** Unsubscribes this browser (local, fast), then deletes the server row. */
async function unsubscribeHere(): Promise<void> {
  const sub = await currentSubscription()
  if (!sub) return
  const endpoint = sub.endpoint
  await sub.unsubscribe().catch(() => false)
  await deleteOnServer(endpoint)
}

/**
 * Removes this device at once, without waiting for another tab, then once
 * more under the push lock, in the background, so that an enable or
 * restoration another tab finishes meanwhile is removed too. `forget` (the
 * switch's Off) also clears the member marker; sign-out keeps it.
 */
async function removeDevice(forget: boolean): Promise<void> {
  generation += 1
  tabs?.postMessage('removed')
  if (forget) setWantedBy('')
  try {
    if (!supported()) return
    await unsubscribeHere()
    void withPushLock(async () => {
      if (forget) setWantedBy('')
      await unsubscribeHere()
    }).catch(() => undefined)
  } catch {
    /* best effort */
  } finally {
    remember(false)
  }
}

/** Deletes this device's row and subscription; never throws. */
export async function removeThisDevice(): Promise<void> {
  await removeDevice(false)
}

/**
 * The switch's Off: removes the device and forgets the member, so that no
 * later sign-in restores it (see removeDevice).
 */
export async function disablePush(): Promise<PushState> {
  await removeDevice(true)
  return pushState()
}

/**
 * Keeps the server row alive: re-saves at most once per 24 hours, and at
 * once when a different member is signed in than the one it was saved for
 * (a shared device). With no subscription, subscribes again when the member
 * signed in is the one who turned notifications on here (see WANTED_BY).
 */
export async function refreshPushSubscription(
  lang: string,
  userKey?: string
): Promise<void> {
  try {
    if (!supported() || Notification.permission !== 'granted') return
    const sub = await currentSubscription()
    if (!sub) {
      // Signed out and in again: the same member gets them back.
      if (await wantedBy(userKey)) {
        const started = generation
        const state = await withPushLock(async () =>
          // Checked again under the lock: another tab may have switched off.
          (await wantedBy(userKey))
            ? subscribeAndSave(lang, userKey, started)
            : 'off'
        )
        if (state === 'on') window.dispatchEvent(new Event(PUSH_CHANGED_EVENT))
      }
      return
    }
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
