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

/**
 * Set by signing out, cleared when a sign-in starts (clearSignedOut) or the
 * member turns the switch on. While set, no tab restores notifications: a
 * tab opened before the sign-out still shows the member signed in.
 */
const SIGNED_OUT = 'cdcf_push_signed_out'

/**
 * The number of the latest action on notifications here, shared by every
 * tab of the site. Turning on, turning off and signing out each take the
 * next number when they start; every step of an action, in any tab, goes on
 * only while the number is still its own, so the latest action wins. A
 * restoration takes no number of its own: any action started after it stops
 * it.
 */
const EPOCH = 'cdcf_push_epoch'
/** Used instead when this browser cannot store the number. */
let localEpoch = 0
let epochStored = true

function readEpoch(): number {
  if (!epochStored) return localEpoch
  try {
    const stored = Number(localStorage.getItem(EPOCH))
    return Number.isSafeInteger(stored) ? stored : 0
  } catch {
    epochStored = false
    return localEpoch
  }
}

/** Starts an action: every action started before it stops at its next step. */
function nextEpoch(): number {
  const next = readEpoch() + 1
  localEpoch = next
  if (epochStored) {
    try {
      localStorage.setItem(EPOCH, String(next))
    } catch {
      epochStored = false
    }
  }
  return next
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

function signedOut(): boolean {
  try {
    return localStorage.getItem(SIGNED_OUT) === '1'
  } catch {
    return false
  }
}

function setSignedOut(on: boolean) {
  try {
    if (on) localStorage.setItem(SIGNED_OUT, '1')
    else localStorage.removeItem(SIGNED_OUT)
  } catch {
    /* storage unavailable */
  }
}

/**
 * Called when the member starts signing in: notifications may be restored
 * again once they are signed in (see refreshPushSubscription).
 */
export function clearSignedOut(): void {
  setSignedOut(false)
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
  // Taken at once, so that an Off or a sign-out started earlier in any tab
  // stops before it removes what this enable makes.
  const mine = nextEpoch()
  setSignedOut(false)
  try {
    // First, before any other await: iOS needs the user gesture.
    const permission = await Notification.requestPermission()
    if (permission === 'denied') return 'denied'
    if (permission !== 'granted') return 'off'
  } catch {
    return 'off'
  }
  return withPushLock(() =>
    subscribeAndSave(lang, userKey, () => readEpoch() === mine)
  )
}

/**
 * Subscribes and saves while `current()` holds; once it no longer does (a
 * later action in any tab), removes what it made and returns 'off'.
 */
async function subscribeAndSave(
  lang: string,
  userKey: string | undefined,
  current: () => boolean
): Promise<PushState> {
  let created: PushSubscription | null = null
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
    // Superseded meanwhile: do not keep or save what was just created.
    if (!current()) {
      await created?.unsubscribe().catch(() => false)
      return 'off'
    }
    if (!(await save(sub, lang))) {
      await created?.unsubscribe().catch(() => false)
      return 'off'
    }
    const who = await fingerprint(userKey)
    // Superseded while saving (switched off or signed out): the save may have
    // landed after the removal, so remove this device again.
    if (!current()) {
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
 * sign-out keeps it, and blocks restorations until the next sign-in.
 */
async function removeDevice(forget: boolean): Promise<void> {
  const mine = nextEpoch()
  const current = () => readEpoch() === mine
  if (forget) setWantedBy('')
  else setSignedOut(true)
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
      if (!signedOut() && (await wantedBy(userKey))) {
        const started = readEpoch()
        // Stops at any action started after this one, and before it saves
        // when the member has signed out in another tab meanwhile.
        const current = () => readEpoch() === started && !signedOut()
        const state = await withPushLock(async () =>
          // Checked again under the lock: another tab may have switched off
          // or signed out.
          current() && (await wantedBy(userKey))
            ? subscribeAndSave(lang, userKey, current)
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
    const started = readEpoch()
    if (!(await save(sub, lang))) return
    // Switched off or signed out while saving: the row may have landed
    // after the removal. Delete it, unless the device is subscribed again.
    if (readEpoch() !== started) {
      if ((await currentSubscription())?.endpoint !== sub.endpoint)
        await deleteOnServer(sub.endpoint)
      return
    }
    remember(true, who)
  } catch {
    /* best effort */
  }
}
