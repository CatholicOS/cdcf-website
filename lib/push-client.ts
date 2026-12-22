export type PushState = 'unsupported' | 'disabled' | 'denied' | 'off' | 'on'

const SAVED_AT = 'cdcf_push_saved_at'
const SAVED_FOR = 'cdcf_push_saved_for'
/**
 * The push address of the last successful save here, with a random id that
 * each save writes anew. A save that fails then removes the subscription it
 * created only when no other tab has saved that same subscription since it
 * started (two refreshes without Web Locks can share one).
 */
const SAVED_ENDPOINT = 'cdcf_push_saved_endpoint'
const RESAVE_MS = 24 * 60 * 60 * 1000
/**
 * Fingerprint of the member who turned phone notifications on here. Signing
 * out keeps it, so that the same member signing in again gets them back;
 * turning the switch off removes it.
 */
const WANTED_BY = 'cdcf_push_wanted_by'

/**
 * The sign-in time (the server's clock, ms since the epoch) of the session
 * that signed out here last, or 0 when it had none. While a tab's session is
 * not newer than that, it restores nothing: a tab opened before the sign-out
 * still shows the member signed in. Only the server's times are compared,
 * never the browser's clock. A restoration with a newer session clears it,
 * and so does turning the switch on, each only once its save has succeeded
 * while it was still the latest action.
 */
const SIGNED_OUT = 'cdcf_push_signed_out'

/**
 * The id of the latest action on notifications here, shared by every tab
 * of the site. Turning on, turning off and signing out each write a new
 * random id when they start; every later step of an action, in any tab,
 * goes on only while the stored id is still its own, so the last one
 * written wins and no two actions can share an id. A restoration or re-save
 * writes none: it reads the id first and stops once it changes.
 */
const ACTION = 'cdcf_push_action'
/** Used instead when this browser cannot store the id. */
let localAction = ''
let actionStored = true

function readAction(): string {
  if (!actionStored) return localAction
  try {
    return localStorage.getItem(ACTION) ?? ''
  } catch {
    actionStored = false
    return localAction
  }
}

let idCounter = 0

function randomId(): string {
  try {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    // Unique, not random: enough for "the last writer wins".
    idCounter += 1
    return `${Date.now().toString(16)}-${idCounter.toString(16)}`
  }
}

/** Starts an action: every action started before it stops at its next step. */
function startAction(): string {
  const id = randomId()
  localAction = id
  if (actionStored) {
    try {
      localStorage.setItem(ACTION, id)
    } catch {
      actionStored = false
    }
  }
  return id
}

/** Fired on window when this device was subscribed again without a tap. */
export const PUSH_CHANGED_EVENT = 'cdcf-push-changed'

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

function remember(on: boolean, savedFor = '', endpoint = '') {
  try {
    if (on) {
      localStorage.setItem(SAVED_AT, String(Date.now()))
      localStorage.setItem(SAVED_FOR, savedFor)
      localStorage.setItem(
        SAVED_ENDPOINT,
        JSON.stringify({ endpoint, save: randomId() })
      )
    } else {
      localStorage.removeItem(SAVED_AT)
      localStorage.removeItem(SAVED_FOR)
      localStorage.removeItem(SAVED_ENDPOINT)
    }
  } catch {
    /* storage unavailable */
  }
}

function readSavedEndpoint(): string {
  try {
    return localStorage.getItem(SAVED_ENDPOINT) ?? ''
  } catch {
    return ''
  }
}

/**
 * Whether a save of `endpoint` succeeded after `before` was read from
 * SAVED_ENDPOINT, in any tab.
 */
function savedSince(before: string, endpoint: string): boolean {
  const now = readSavedEndpoint()
  if (now === '' || now === before) return false
  try {
    return (JSON.parse(now) as { endpoint?: unknown }).endpoint === endpoint
  } catch {
    return false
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

function setSignedOut(departing?: number | false) {
  try {
    if (departing !== false)
      localStorage.setItem(
        SIGNED_OUT,
        String(
          typeof departing === 'number' && Number.isFinite(departing)
            ? departing
            : 0
        )
      )
    else localStorage.removeItem(SIGNED_OUT)
  } catch {
    /* storage unavailable */
  }
}

/**
 * Whether a session established at `signedInAt` may restore notifications:
 * when no sign-out is recorded, or the session was signed in later than the
 * one that signed out. Both times come from the server. A session without a
 * sign-in time is never later.
 */
function mayRestore(signedInAt?: number): boolean {
  let flag: string | null
  try {
    flag = localStorage.getItem(SIGNED_OUT)
  } catch {
    return true
  }
  if (flag === null) return true
  const at = Number(flag)
  return (
    typeof signedInAt === 'number' && Number.isFinite(at) && signedInAt > at
  )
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
    // Bounded, body included: it is awaited under the push lock.
    const res = await fetch('/api/push/key', {
      signal: deadline(LOCKED_REQUEST_TIMEOUT_MS),
    })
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

/** How long a request made while holding the push lock may take. */
export const LOCKED_REQUEST_TIMEOUT_MS = 10_000

/** A signal that aborts after `ms`; an abort rejects the fetch. */
function deadline(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms)
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}

async function save(sub: PushSubscription, lang: string): Promise<boolean> {
  const json = sub.toJSON()
  const res = await fetch('/api/push/subscriptions', {
    signal: deadline(LOCKED_REQUEST_TIMEOUT_MS),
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
  // Taken at once, so that an Off or a sign-out started earlier in any tab
  // stops before it removes what this enable makes.
  const mine = startAction()
  try {
    // First, before any other await: iOS needs the user gesture.
    const permission = await Notification.requestPermission()
    if (permission === 'denied') return 'denied'
    if (permission !== 'granted') return 'off'
  } catch {
    return 'off'
  }
  return withPushLock(() =>
    subscribeAndSave(lang, userKey, () => readAction() === mine)
  )
}

/**
 * Subscribes and saves while `current()` holds; once it no longer does (a
 * later action in any tab), removes what it made and returns 'off'. Only a
 * save that succeeds while still current clears the sign-out mark: one that
 * fails or is superseded leaves it, so a stale tab stays held back.
 */
async function subscribeAndSave(
  lang: string,
  userKey: string | undefined,
  current: () => boolean
): Promise<PushState> {
  let created: PushSubscription | null = null
  const before = readSavedEndpoint()
  // A save failed: remove what this attempt created, unless another tab has
  // saved that same subscription since (it is then that tab's device). That
  // keeps it on only while this attempt is still the latest action: an Off
  // or sign-out started since has removed it, or is about to.
  const abandon = async (): Promise<PushState> => {
    if (!created) return 'off'
    if (savedSince(before, created.endpoint)) return current() ? 'on' : 'off'
    await created.unsubscribe().catch(() => false)
    return 'off'
  }
  try {
    if (!current()) return 'off'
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
    // Before the save: a successful save is recorded with no wait in
    // between, so that a failed save in another tab sees it (see abandon).
    const who = await fingerprint(userKey)
    // Superseded meanwhile: do not keep or save what was just created.
    if (!current()) {
      await created?.unsubscribe().catch(() => false)
      return 'off'
    }
    if (!(await save(sub, lang))) return await abandon()
    // Superseded while saving (switched off or signed out): the save may have
    // landed after the removal, so remove this device again.
    if (!current()) {
      await sub.unsubscribe().catch(() => false)
      await deleteOnServer(sub.endpoint)
      return 'off'
    }
    remember(true, who, sub.endpoint)
    if (who) setWantedBy(who)
    // Saved and still current: no older session's sign-out applies here now.
    setSignedOut(false)
    return 'on'
  } catch {
    // The save never completed: do not leave a device the server lacks.
    return await abandon().catch(() => 'off' as const)
  }
}

async function deleteOnServer(endpoint: string): Promise<void> {
  try {
    await fetch('/api/push/subscriptions', {
      signal: deadline(LOCKED_REQUEST_TIMEOUT_MS),
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    })
  } catch {
    /* best effort */
  }
}

/** Unsubscribes this browser (local, fast), then deletes the server row. */
async function unsubscribeHere(current: () => boolean): Promise<void> {
  const sub = await currentSubscription()
  if (!sub || !current()) return
  const endpoint = sub.endpoint
  await sub.unsubscribe().catch(() => false)
  await deleteOnServer(endpoint)
}

/**
 * Removes this device at once, without waiting for another tab, then once
 * more under the push lock, in the background, so that an enable or
 * restoration another tab was finishing is removed too. Both passes stop
 * once a later action has started, so neither undoes an enable begun after
 * this removal. `forget` (the switch's Off) also clears the member marker;
 * sign-out keeps it, and blocks restorations by sessions no newer than the
 * departing one, whose server-side sign-in time is `signedInAt`.
 */
async function removeDevice(
  forget: boolean,
  signedInAt?: number
): Promise<void> {
  const mine = startAction()
  const current = () => readAction() === mine
  if (forget) setWantedBy('')
  else setSignedOut(signedInAt)
  try {
    if (!supported()) return
    await unsubscribeHere(current)
    void withPushLock(async () => {
      if (!current()) return
      if (forget) setWantedBy('')
      await unsubscribeHere(current)
    }).catch(() => undefined)
  } catch {
    /* best effort */
  } finally {
    // Not when an enable started since: it has saved the device again.
    if (current()) remember(false)
  }
}

/**
 * Deletes this device's row and subscription; never throws. `signedInAt` is
 * the departing session's sign-in time, as the server recorded it.
 */
export async function removeThisDevice(signedInAt?: number): Promise<void> {
  await removeDevice(false, signedInAt)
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
 * signed in is the one who turned notifications on here (see WANTED_BY) and
 * their session, established at `signedInAt`, is newer than the last
 * sign-out (see SIGNED_OUT).
 */
export async function refreshPushSubscription(
  lang: string,
  userKey?: string,
  signedInAt?: number
): Promise<void> {
  try {
    if (!supported() || Notification.permission !== 'granted') return
    // Read before anything is awaited: any action started from here on
    // stops this refresh.
    const started = readAction()
    const sub = await currentSubscription()
    if (!sub) {
      // Signed out and in again: the same member gets them back.
      if (!mayRestore(signedInAt) || !(await wantedBy(userKey))) return
      // Stops at any action started since, and before it saves when the
      // member has signed out in another tab meanwhile.
      const current = () => readAction() === started && mayRestore(signedInAt)
      if (!current()) return
      // The sign-out mark stays until the restoration has saved (see
      // subscribeAndSave), so a failed one leaves stale tabs held back.
      const state = await withPushLock(async () =>
        // Checked again under the lock: another tab may have switched off
        // or signed out.
        current() && (await wantedBy(userKey))
          ? subscribeAndSave(lang, userKey, current)
          : 'off'
      )
      if (state === 'on') window.dispatchEvent(new Event(PUSH_CHANGED_EVENT))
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
    // Switched off or signed out meanwhile: the subscription read may be gone.
    if (readAction() !== started) return
    if (!(await save(sub, lang))) return
    // Switched off or signed out while saving: the row may have landed
    // after the removal. Delete it, unless the device is subscribed again.
    if (readAction() !== started) {
      if ((await currentSubscription())?.endpoint !== sub.endpoint)
        await deleteOnServer(sub.endpoint)
      return
    }
    remember(true, who, sub.endpoint)
  } catch {
    /* best effort */
  }
}
