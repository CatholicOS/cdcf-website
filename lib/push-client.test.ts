// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  disablePush,
  enablePush,
  LOCKED_REQUEST_TIMEOUT_MS,
  pushState,
  PUSH_CHANGED_EVENT,
  pushResumable,
  refreshPushSubscription,
  removeThisDevice,
  urlBase64ToUint8Array,
} from './push-client'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const sub = (endpoint = 'https://push.example/1') => ({
  endpoint,
  toJSON: () => ({ endpoint, keys: { p256dh: 'P', auth: 'A' } }),
  unsubscribe: vi.fn(() => {
    subscription = null
    return Promise.resolve(true)
  }),
})

let fetchMock: ReturnType<typeof vi.fn>
let subscription: ReturnType<typeof sub> | null
let registration: {
  active: unknown
  pushManager: {
    getSubscription: ReturnType<typeof vi.fn>
    subscribe: ReturnType<typeof vi.fn>
  }
}
let permission: string
let requestPermission: ReturnType<typeof vi.fn>
let register: ReturnType<typeof vi.fn>

function install() {
  subscription = null
  registration = {
    active: {},
    pushManager: {
      getSubscription: vi.fn(() => Promise.resolve(subscription)),
      subscribe: vi.fn(() => {
        subscription = sub()
        return Promise.resolve(subscription)
      }),
    },
  }
  register = vi.fn(() => Promise.resolve(registration))
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register,
      getRegistration: vi.fn(() => Promise.resolve(registration)),
      ready: Promise.resolve(registration),
    },
  })
  vi.stubGlobal('PushManager', class {})
  requestPermission = vi.fn(() => Promise.resolve(permission))
  vi.stubGlobal('Notification', {
    get permission() {
      return permission
    },
    requestPermission,
  })
}

beforeEach(() => {
  permission = 'default'
  localStorage.clear()
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/push/key') return json({ key: 'BAAA' })
    if (init?.method === 'POST') return json({ saved: true }, 201)
    if (init?.method === 'DELETE') return json({ deleted: true })
    return json({}, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  install()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

/** A sign-in time after anything done so far in the test. */
const later = () => Date.now() + 1000

const posts = () =>
  fetchMock.mock.calls.filter(
    ([u, i]) => u === '/api/push/subscriptions' && i?.method === 'POST'
  )

describe('urlBase64ToUint8Array', () => {
  it('decodes url-safe base64', () => {
    expect([...urlBase64ToUint8Array('-_8')]).toEqual([251, 255])
  })
})

describe('pushState', () => {
  it('is unsupported without PushManager', async () => {
    vi.stubGlobal('PushManager', undefined)
    expect(await pushState()).toBe('unsupported')
  })

  it('is disabled when the server key is empty', async () => {
    fetchMock.mockImplementation(async () => json({ key: '' }))
    expect(await pushState()).toBe('disabled')
  })

  it('is denied when permission is denied', async () => {
    permission = 'denied'
    expect(await pushState()).toBe('denied')
  })

  it('is off without a subscription and on with one', async () => {
    expect(await pushState()).toBe('off')
    subscription = sub()
    expect(await pushState()).toBe('on')
  })
})

describe('enablePush', () => {
  it('registers, subscribes, posts and returns on', async () => {
    permission = 'default'
    requestPermission.mockImplementation(() => {
      permission = 'granted'
      return Promise.resolve('granted')
    })
    expect(await enablePush('it')).toBe('on')
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
    expect(registration.pushManager.subscribe.mock.calls[0][0]).toMatchObject({
      userVisibleOnly: true,
    })
    const [, init] = posts()[0]
    expect(JSON.parse(init.body)).toEqual({
      endpoint: 'https://push.example/1',
      keys: { p256dh: 'P', auth: 'A' },
      lang: 'it',
    })
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeTruthy()
  })

  it('returns denied without posting when permission is refused', async () => {
    requestPermission.mockResolvedValue('denied')
    permission = 'denied'
    expect(await enablePush('en')).toBe('denied')
    expect(posts()).toHaveLength(0)
  })

  it('does not stay on when the server refuses the subscription', async () => {
    permission = 'granted'
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/api/push/key'
        ? json({ key: 'BAAA' })
        : init?.method === 'POST'
          ? json({ code: 'push_disabled' }, 503)
          : json({ deleted: true })
    )
    expect(await enablePush('en')).toBe('off')
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })
})

describe('enablePush cleanup', () => {
  it('is cancelled by removeThisDevice before it saves', async () => {
    permission = 'granted'
    let release: (s: ReturnType<typeof sub>) => void = () => {}
    registration.pushManager.subscribe.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve
        })
    )
    const pending = enablePush('en')
    await new Promise((r) => setTimeout(r, 0))
    await removeThisDevice()
    const created = sub()
    subscription = created
    release(created)
    expect(await pending).toBe('off')
    expect(posts()).toHaveLength(0)
    expect(created.unsubscribe).toHaveBeenCalled()
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })

  it('unsubscribes a new subscription when the save rejects', async () => {
    permission = 'granted'
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      throw new Error('offline')
    })
    expect(await enablePush('en')).toBe('off')
    expect(subscription).toBeNull()
  })

  it('unsubscribes a new subscription when the save is refused', async () => {
    permission = 'granted'
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/push/key' ? json({ key: 'BAAA' }) : json({}, 503)
    )
    expect(await enablePush('en')).toBe('off')
    expect(subscription).toBeNull()
  })

  it('keeps a pre-existing subscription when the save fails', async () => {
    permission = 'granted'
    const existing = sub()
    subscription = existing
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      throw new Error('offline')
    })
    expect(await enablePush('en')).toBe('off')
    expect(existing.unsubscribe).not.toHaveBeenCalled()
    expect(subscription).toBe(existing)
  })
})

describe('enablePush across tabs', () => {
  it("a failed enable does not undo another tab's saved subscription", async () => {
    permission = 'granted'
    // The browser's lock manager, shared by every tab of the origin.
    let queue: Promise<unknown> = Promise.resolve()
    const requested: string[] = []
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (name: string, fn: () => Promise<unknown>) => {
          requested.push(name)
          const run = queue.then(fn, fn)
          queue = run.catch(() => undefined)
          return run
        },
      },
    })
    let post = 0
    let failA: (e: Error) => void = () => undefined
    const aSave = new Promise<Response>((_, reject) => {
      failA = reject
    })
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method !== 'POST') return json({})
      post += 1
      // Tab A's save stays pending until the test rejects it.
      if (post === 1) return aSave
      return json({ saved: true }, 201)
    })
    const tabA = enablePush('en')
    // B starts once A's save is under way: started earlier, it would
    // supersede A before A subscribed.
    await vi.waitFor(() => expect(post).toBe(1))
    const tabB = enablePush('en')
    // B must be waiting for the lock A holds, not running beside A.
    await vi.waitFor(() =>
      expect(requested).toEqual(['cdcf-push', 'cdcf-push'])
    )
    expect(post).toBe(1)
    failA(new Error('offline'))
    expect(await tabA).toBe('off')
    expect(await tabB).toBe('on')
    expect(subscription).not.toBeNull()
    Reflect.deleteProperty(navigator, 'locks')
  })
})

describe('requests made under the push lock', () => {
  it('give up after the deadline, so a later enable is not blocked', async () => {
    permission = 'granted'
    vi.useFakeTimers()
    // The built-in timeout runs on a real clock; follow the fake one.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      const c = new AbortController()
      setTimeout(() => c.abort(), ms)
      return c.signal
    })
    let queue: Promise<unknown> = Promise.resolve()
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (_name: string, fn: () => Promise<unknown>) => {
          const run = queue.then(fn, fn)
          queue = run.catch(() => undefined)
          return run
        },
      },
    })
    let stalled = true
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method === 'POST' && stalled) {
        // Never settles unless the request is aborted.
        return new Promise<Response>((_, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new Error('aborted'))
          )
        })
      }
      return json({ saved: true }, 201)
    })
    const first = enablePush('en')
    await vi.advanceTimersByTimeAsync(LOCKED_REQUEST_TIMEOUT_MS + 1)
    expect(await first).toBe('off')
    expect(subscription).toBeNull()
    stalled = false
    expect(await enablePush('en')).toBe('on')
    Reflect.deleteProperty(navigator, 'locks')
    vi.restoreAllMocks()
  })
})

describe('the key lookup made under the push lock', () => {
  it('gives up after the deadline, so a later enable is not blocked', async () => {
    permission = 'granted'
    // The member turned them on here; the subscription is since gone.
    await enablePush('en', 'a@example.org')
    subscription = null
    vi.useFakeTimers()
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      const c = new AbortController()
      setTimeout(() => c.abort(), ms)
      return c.signal
    })
    let queue: Promise<unknown> = Promise.resolve()
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (_name: string, fn: () => Promise<unknown>) => {
          const run = queue.then(fn, fn)
          queue = run.catch(() => undefined)
          return run
        },
      },
    })
    let stalled = true
    let keyCalls = 0
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') {
        keyCalls += 1
        if (!stalled) return json({ key: 'BAAA' })
        // Never settles unless the request is aborted.
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('aborted'))
          )
        })
      }
      return json({ saved: true }, 201)
    })
    const restoring = refreshPushSubscription('en', 'a@example.org', later())
    await vi.waitFor(() => expect(keyCalls).toBe(1))
    await vi.advanceTimersByTimeAsync(LOCKED_REQUEST_TIMEOUT_MS + 1)
    await restoring
    expect(subscription).toBeNull()
    stalled = false
    expect(await enablePush('en')).toBe('on')
    Reflect.deleteProperty(navigator, 'locks')
    vi.restoreAllMocks()
  })
})

describe('enablePush ordering', () => {
  it('asks for permission before any network call', async () => {
    const order: string[] = []
    requestPermission.mockImplementation(() => {
      order.push('permission')
      permission = 'granted'
      return Promise.resolve('granted')
    })
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      order.push(`fetch ${init?.method ?? 'GET'} ${url}`)
      return url === '/api/push/key' ? json({ key: 'BAAA' }) : json({}, 201)
    })
    await enablePush('en')
    expect(order[0]).toBe('permission')
    expect(order[1]).toBe('fetch GET /api/push/key')
  })

  it('returns to the current state when the worker never activates', async () => {
    vi.useFakeTimers()
    permission = 'granted'
    registration.pushManager.subscribe.mockImplementation(
      () => new Promise(() => {})
    )
    ;(registration as Record<string, unknown>).active = null
    const result = enablePush('en')
    await vi.advanceTimersByTimeAsync(11_000)
    expect(await result).toBe('off')
  })
})

describe('refreshPushSubscription', () => {
  it('re-posts only after 24 hours', async () => {
    vi.useFakeTimers()
    permission = 'granted'
    subscription = sub()
    localStorage.setItem('cdcf_push_saved_at', String(Date.now()))
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(0)
    vi.setSystemTime(Date.now() + 25 * 3600 * 1000)
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(1)
  })

  it('re-posts at once when another member is signed in', async () => {
    permission = 'granted'
    subscription = sub()
    await enablePush('en', 'a@example.org')
    expect(posts()).toHaveLength(1)
    expect(localStorage.getItem('cdcf_push_saved_for')).not.toContain('a@')
    await refreshPushSubscription('en', 'a@example.org')
    expect(posts()).toHaveLength(1)
    await refreshPushSubscription('en', 'b@example.org')
    expect(posts()).toHaveLength(2)
    await refreshPushSubscription('en', 'b@example.org')
    expect(posts()).toHaveLength(2)
  })

  it('does not post when the server has no key', async () => {
    permission = 'granted'
    subscription = sub()
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/push/key' ? json({ key: '' }) : json({})
    )
    await refreshPushSubscription('en', 'a@example.org')
    expect(posts()).toHaveLength(0)
  })

  it('still re-saves when local storage throws', async () => {
    permission = 'granted'
    subscription = sub()
    const broken = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    vi.stubGlobal('localStorage', {
      getItem: broken,
      setItem: broken,
      removeItem: broken,
    })
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(1)
  })

  it('does nothing when off', async () => {
    permission = 'granted'
    await refreshPushSubscription('en')
    expect(posts()).toHaveLength(0)
  })
})

describe('after signing out and in again', () => {
  it('subscribes again for the member who turned it on', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice()
    expect(subscription).toBeNull()
    await refreshPushSubscription('it', 'a@example.org', later())
    expect(subscription).not.toBeNull()
    expect(posts()).toHaveLength(2)
    expect(JSON.parse(posts()[1][1].body).lang).toBe('it')
  })

  it('does not subscribe for another member', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice()
    await refreshPushSubscription('en', 'b@example.org', later())
    expect(subscription).toBeNull()
    expect(posts()).toHaveLength(1)
  })

  it('does not subscribe after the switch was turned off', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await disablePush()
    await refreshPushSubscription('en', 'a@example.org')
    expect(subscription).toBeNull()
    expect(posts()).toHaveLength(1)
  })

  it('stays off when the browser refuses without a tap', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice()
    registration.pushManager.subscribe.mockRejectedValueOnce(
      new DOMException('gesture', 'NotAllowedError')
    )
    await refreshPushSubscription('en', 'a@example.org', later())
    expect(subscription).toBeNull()
    expect(await pushResumable('a@example.org')).toBe(true)
  })

  it('is resumable only for the member who turned it on', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    expect(await pushResumable('a@example.org')).toBe(false)
    await removeThisDevice()
    expect(await pushResumable('a@example.org')).toBe(true)
    expect(await pushResumable('b@example.org')).toBe(false)
    expect(await pushResumable()).toBe(false)
    await refreshPushSubscription('en', 'b@example.org', later())
    await disablePush()
    expect(await pushResumable('a@example.org')).toBe(false)
  })
})

describe('switching off while turning on', () => {
  it('is not undone by a save that finishes afterwards', async () => {
    permission = 'granted'
    let finishPost: (r: Response) => void = () => {}
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method === 'POST')
        return new Promise<Response>((r) => (finishPost = r))
      return json({ deleted: true })
    })
    const pending = enablePush('en', 'a@example.org')
    await new Promise((r) => setTimeout(r, 0))
    await disablePush()
    finishPost(json({ saved: true }, 201))
    expect(await pending).toBe('off')
    expect(subscription).toBeNull()
    expect(localStorage.getItem('cdcf_push_wanted_by')).toBeNull()
    // The save landed after the switch-off's DELETE: deleted again.
    const methods = fetchMock.mock.calls
      .filter(([u]) => u === '/api/push/subscriptions')
      .map(([, i]) => i?.method)
    expect(methods.at(-1)).toBe('DELETE')
    await refreshPushSubscription('en', 'a@example.org')
    expect(subscription).toBeNull()
  })
})

describe('across tabs', () => {
  /** A second tab: its own copy of the module, sharing the browser. */
  const otherTab = async () => {
    vi.resetModules()
    return await import('./push-client')
  }
  let names: string[]
  let release: () => void
  const blockLock = () => {
    names = []
    let queue: Promise<unknown> = new Promise<void>((r) => (release = r))
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (name: string, fn: () => Promise<unknown>) => {
          names.push(name)
          const run = queue.then(fn, fn)
          queue = run.catch(() => undefined)
          return run
        },
      },
    })
  }
  const markWanted = async (key: string) => {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(key)
    )
    localStorage.setItem(
      'cdcf_push_wanted_by',
      Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0')
      ).join('')
    )
  }
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks')
  })

  it('switching off takes the push lock', async () => {
    blockLock()
    release()
    await disablePush()
    expect(names).toContain('cdcf-push')
  })

  it('switching off unsubscribes at once, even while another tab holds the lock', async () => {
    permission = 'granted'
    subscription = sub()
    const s = subscription
    blockLock()
    void disablePush()
    await new Promise((r) => setTimeout(r, 0))
    expect(s.unsubscribe).toHaveBeenCalled()
    release()
  })

  it('a restoration that passed its first check is stopped by an Off in another tab', async () => {
    permission = 'granted'
    vi.stubGlobal('BroadcastChannel', undefined)
    await markWanted('a@example.org')
    blockLock()
    const restorer = await otherTab()
    const restoring = restorer.refreshPushSubscription('en', 'a@example.org')
    await new Promise((r) => setTimeout(r, 0))
    const switcher = await otherTab()
    const off = switcher.disablePush()
    release()
    await restoring
    await off
    expect(posts()).toHaveLength(0)
    expect(subscription).toBeNull()
  })

  it('a sign-out in another tab stops a restoration that has not subscribed yet', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    let registered: () => void = () => {}
    register.mockImplementation(
      () => new Promise((r) => (registered = () => r(registration)))
    )
    const restorer = await otherTab()
    const restoring = restorer.refreshPushSubscription('en', 'a@example.org')
    await vi.waitFor(() => expect(register).toHaveBeenCalled())
    // Nothing subscribed yet, so the sign-out has nothing to remove.
    expect(subscription).toBeNull()
    const signer = await otherTab()
    await signer.removeThisDevice()
    registered()
    await restoring
    expect(subscription).toBeNull()
    // The member keeps the marker, for their next sign-in.
    expect(localStorage.getItem('cdcf_push_wanted_by')).not.toBeNull()
  })

  it('an Off in another tab stops a restoration that has not subscribed yet', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    let registered: () => void = () => {}
    register.mockImplementation(
      () => new Promise((r) => (registered = () => r(registration)))
    )
    const restorer = await otherTab()
    const restoring = restorer.refreshPushSubscription('en', 'a@example.org')
    await vi.waitFor(() => expect(register).toHaveBeenCalled())
    const switcher = await otherTab()
    await switcher.disablePush()
    registered()
    await restoring
    expect(subscription).toBeNull()
    expect(posts()).toHaveLength(0)
  })

  it('a stale tab of the departing session does not restore', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    const departing = 1_700_000_000_000
    const signer = await otherTab()
    await signer.removeThisDevice(departing)
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe(String(departing))
    // A stale tab, still showing the member signed in, starts its refresh
    // only now, after the sign-out: same session, same time.
    const restorer = await otherTab()
    await restorer.refreshPushSubscription('en', 'a@example.org', departing)
    // An older session, and one from before the sign-in time was recorded.
    await restorer.refreshPushSubscription(
      'en',
      'a@example.org',
      departing - 60_000
    )
    await restorer.refreshPushSubscription('en', 'a@example.org')
    expect(subscription).toBeNull()
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(posts()).toHaveLength(0)
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe(String(departing))
  })

  it('a later sign-in restores, with no button involved, and keeps the mark', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    const departing = 1_700_000_000_000
    const signer = await otherTab()
    await signer.removeThisDevice(departing)
    // The member signs in again by any path (e.g. /review's redirect): the
    // new session is newer than the departing one.
    const restorer = await otherTab()
    await restorer.refreshPushSubscription(
      'en',
      'a@example.org',
      departing + 1000
    )
    expect(subscription).not.toBeNull()
    expect(posts()).toHaveLength(1)
    // Only the switch clears the mark: a restoration leaves it, so that it
    // can never erase a sign-out recorded meanwhile by another tab.
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe(String(departing))
  })

  it('a session older than the sign-out stays held back after a restoration', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    const departing = 1_700_000_000_000
    const signer = await otherTab()
    await signer.removeThisDevice(departing)
    const restorer = await otherTab()
    await restorer.refreshPushSubscription('en', 'a@example.org', departing + 1)
    expect(subscription).not.toBeNull()
    // The device is dropped again; a tab still on the departed session finds
    // the mark and does not subscribe.
    subscription = null
    const stale = await otherTab()
    await stale.refreshPushSubscription('en', 'a@example.org', departing - 1)
    expect(subscription).toBeNull()
  })

  it('a departing session without a sign-in time is beaten by any later one', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    const signer = await otherTab()
    await signer.removeThisDevice()
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe('0')
    const restorer = await otherTab()
    // Still no sign-in time: never greater.
    await restorer.refreshPushSubscription('en', 'a@example.org')
    expect(subscription).toBeNull()
    await restorer.refreshPushSubscription('en', 'a@example.org', 1)
    expect(subscription).not.toBeNull()
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe('0')
  })

  it.each([
    ['ahead of', 10 * 365 * 24 * 3600 * 1000],
    ['behind', -10 * 365 * 24 * 3600 * 1000],
  ])('is not affected by a browser clock %s the server', async (_n, skew) => {
    permission = 'granted'
    await markWanted('a@example.org')
    const departing = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockReturnValue(departing + skew)
    const signer = await otherTab()
    await signer.removeThisDevice(departing)
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe(String(departing))
    const restorer = await otherTab()
    await restorer.refreshPushSubscription('en', 'a@example.org', departing)
    expect(subscription).toBeNull()
    await restorer.refreshPushSubscription(
      'en',
      'a@example.org',
      departing + 1000
    )
    expect(subscription).not.toBeNull()
    vi.restoreAllMocks()
  })

  it('two actions started at once get different ids, and the later write wins', async () => {
    permission = 'granted'
    subscription = sub()
    const tabA = await otherTab()
    const tabB = await otherTab()
    const real = localStorage
    // [B's id, A's id] for the key A writes first.
    const ids: string[] = []
    let fired = false
    let enabling: Promise<string> | undefined
    // B's enable starts between A's start and A's write, so both have read
    // the store before either writes; A writes last.
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: (k: string, v: string) => {
        if (!fired) {
          fired = true
          enabling = tabB.enablePush('en', 'a@example.org')
          ids.push(real.getItem(k) ?? '', v)
        }
        real.setItem(k, v)
      },
    })
    const off = tabA.disablePush()
    expect(ids).toHaveLength(2)
    expect(ids[0]).not.toBe(ids[1])
    await off
    // A's Off wrote last: B's enable stops and leaves nothing behind.
    expect(await enabling).toBe('off')
    await new Promise((r) => setTimeout(r, 0))
    expect(subscription).toBeNull()
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })

  it("an Off's queued cleanup leaves an enable that another tab started later", async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    subscription = sub('https://push.example/old')
    blockLock()
    release()
    let finishDelete: () => void = () => {}
    let deletes = 0
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method === 'POST') return json({ saved: true }, 201)
      deletes += 1
      if (deletes === 1)
        return new Promise<Response>(
          (r) => (finishDelete = () => r(json({ deleted: true })))
        )
      return json({ deleted: true })
    })
    const tabA = await otherTab()
    const tabB = await otherTab()
    const off = tabA.disablePush()
    await vi.waitFor(() => expect(deletes).toBe(1))
    // While A's DELETE is pending, B turns notifications on again.
    expect(await tabB.enablePush('en', 'a@example.org')).toBe('on')
    const enabled = subscription
    expect(enabled).not.toBeNull()
    finishDelete()
    await off
    // Let A's queued pass run under the lock.
    await new Promise((r) => setTimeout(r, 0))
    await tabA.pushState()
    expect(subscription).toBe(enabled)
    expect(enabled?.unsubscribe).not.toHaveBeenCalled()
    expect(localStorage.getItem('cdcf_push_wanted_by')).not.toBeNull()
    expect(localStorage.getItem('cdcf_push_saved_at')).not.toBeNull()
    expect(await tabA.pushState()).toBe('on')
    expect(await tabB.pushState()).toBe('on')
  })

  it('a restoration whose save fails keeps the sign-out mark', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    const departing = 1_700_000_000_000
    const signer = await otherTab()
    await signer.removeThisDevice(departing)
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/api/push/key'
        ? json({ key: 'BAAA' })
        : init?.method === 'POST'
          ? json({ code: 'push_disabled' }, 503)
          : json({ deleted: true })
    )
    const restorer = await otherTab()
    await restorer.refreshPushSubscription(
      'en',
      'a@example.org',
      departing + 1000
    )
    expect(subscription).toBeNull()
    // A stale tab of the departing session must still be held back.
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe(String(departing))
  })

  it('a restoration superseded by a sign-out in another tab keeps the new mark', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    const departing = 1_700_000_000_000
    const signer = await otherTab()
    await signer.removeThisDevice(departing)
    let finishPost: () => void = () => {}
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method === 'POST')
        return new Promise<Response>(
          (r) => (finishPost = () => r(json({ saved: true }, 201)))
        )
      return json({ deleted: true })
    })
    const restorer = await otherTab()
    const restoring = restorer.refreshPushSubscription(
      'en',
      'a@example.org',
      departing + 1000
    )
    await vi.waitFor(() => expect(posts()).toHaveLength(1))
    // The restoring session signs out in another tab while the save is out.
    const second = await otherTab()
    await second.removeThisDevice(departing + 1000)
    finishPost()
    await restoring
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe(
      String(departing + 1000)
    )
    expect(subscription).toBeNull()
  })

  it("a failed save does not undo another tab's save of the same subscription", async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    // No Web Locks: both refreshes run side by side.
    let failA: (e: Error) => void = () => undefined
    let post = 0
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method !== 'POST') return json({ deleted: true })
      post += 1
      if (post === 1)
        return new Promise<Response>((_, reject) => (failA = reject))
      return json({ saved: true }, 201)
    })
    // A's registration waits until B's has begun, so that B finds no
    // subscription yet; B's waits until A's save is under way.
    let releaseA: () => void = () => {}
    let releaseB: () => void = () => {}
    const gates = [
      new Promise<void>((r) => (releaseA = r)),
      new Promise<void>((r) => (releaseB = r)),
    ]
    register.mockImplementation(async () => {
      await gates.shift()
      return registration
    })
    const tabA = await otherTab()
    const tabB = await otherTab()
    const a = tabA.refreshPushSubscription('en', 'a@example.org', 1)
    // A registers first, or it would wait at B's gate.
    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const b = tabB.refreshPushSubscription('en', 'a@example.org', 1)
    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    releaseA()
    await vi.waitFor(() => expect(post).toBe(1))
    const created = subscription
    expect(created).not.toBeNull()
    releaseB()
    await b
    expect(post).toBe(2)
    // B adopted A's subscription rather than making one of its own.
    expect(registration.pushManager.subscribe).toHaveBeenCalledTimes(1)
    failA(new Error('offline'))
    await a
    expect(subscription).toBe(created)
    expect(created?.unsubscribe).not.toHaveBeenCalled()
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === 'DELETE')
    ).toHaveLength(0)
  })

  it('a save is recorded as soon as it succeeds, before any other wait', async () => {
    permission = 'granted'
    await markWanted('a@example.org')
    // Once B's save has succeeded, every fingerprint waits until released.
    const realDigest = crypto.subtle.digest.bind(crypto.subtle)
    let hold = false
    let releaseDigests: () => void = () => {}
    const digestsReleased = new Promise<void>((r) => (releaseDigests = r))
    const digest = vi
      .spyOn(crypto.subtle, 'digest')
      .mockImplementation(async (...args) => {
        if (hold) await digestsReleased
        return realDigest(...args)
      })
    let failA: (e: Error) => void = () => undefined
    let post = 0
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method !== 'POST') return json({ deleted: true })
      post += 1
      if (post === 1)
        return new Promise<Response>((_, reject) => (failA = reject))
      hold = true
      return json({ saved: true }, 201)
    })
    let releaseB: () => void = () => {}
    const gate = new Promise<void>((r) => (releaseB = r))
    let registers = 0
    register.mockImplementation(async () => {
      registers += 1
      if (registers === 2) await gate
      return registration
    })
    try {
      const tabA = await otherTab()
      const tabB = await otherTab()
      const a = tabA.refreshPushSubscription('en', 'a@example.org', 1)
      const b = tabB.refreshPushSubscription('en', 'a@example.org', 1)
      await vi.waitFor(() => expect(post).toBe(1))
      const created = subscription
      releaseB()
      await vi.waitFor(() => expect(post).toBe(2))
      await new Promise((r) => setTimeout(r, 0))
      // A's save fails while B's successful save goes on.
      failA(new Error('offline'))
      await a
      expect(created?.unsubscribe).not.toHaveBeenCalled()
      expect(subscription).toBe(created)
      releaseDigests()
      await b
      expect(subscription).toBe(created)
    } finally {
      releaseDigests()
      digest.mockRestore()
    }
  })
})

describe('an Off while a save is out', () => {
  it("is not reported as on when another tab's save is recorded", async () => {
    permission = 'granted'
    let failPost: (e: Error) => void = () => undefined
    let finishDelete: () => void = () => {}
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method === 'POST')
        return new Promise<Response>((_, reject) => (failPost = reject))
      return new Promise<Response>(
        (r) => (finishDelete = () => r(json({ deleted: true })))
      )
    })
    const pending = enablePush('en', 'a@example.org')
    await vi.waitFor(() => expect(posts()).toHaveLength(1))
    const created = subscription
    // Another tab's refresh saved this same subscription meanwhile.
    localStorage.setItem(
      'cdcf_push_saved_endpoint',
      JSON.stringify({ endpoint: 'https://push.example/1', save: 'other' })
    )
    // Off: unsubscribes at once, then waits for its DELETE.
    const off = disablePush()
    await vi.waitFor(() => expect(created?.unsubscribe).toHaveBeenCalled())
    const unsubscribes = created?.unsubscribe.mock.calls.length
    failPost(new Error('offline'))
    expect(await pending).toBe('off')
    expect(created?.unsubscribe.mock.calls.length).toBe(unsubscribes)
    finishDelete()
    await off
  })
})

describe('the signed-out mark', () => {
  it('is cleared by turning the switch on', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice(5000)
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe('5000')
    expect(await enablePush('en', 'a@example.org')).toBe('on')
    expect(localStorage.getItem('cdcf_push_signed_out')).toBeNull()
  })

  it('a record of the address left from before does not keep a failed save', async () => {
    permission = 'granted'
    // Saved here once, then dropped by the browser without an Off.
    localStorage.setItem(
      'cdcf_push_saved_endpoint',
      JSON.stringify({ endpoint: 'https://push.example/1', save: 'old' })
    )
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/api/push/key'
        ? json({ key: 'BAAA' })
        : init?.method === 'POST'
          ? json({ code: 'push_disabled' }, 503)
          : json({ deleted: true })
    )
    expect(await enablePush('en', 'a@example.org')).toBe('off')
    expect(subscription).toBeNull()
  })

  it('a save of another address meanwhile does not keep a failed save', async () => {
    permission = 'granted'
    let failSave: (e: Error) => void = () => undefined
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method === 'POST')
        return new Promise<Response>((_, reject) => (failSave = reject))
      return json({ deleted: true })
    })
    const pending = enablePush('en', 'a@example.org')
    await vi.waitFor(() => expect(posts()).toHaveLength(1))
    const created = subscription
    // Another tab saved a different subscription while this save was out.
    localStorage.setItem(
      'cdcf_push_saved_endpoint',
      JSON.stringify({ endpoint: 'https://push.example/other', save: 'x' })
    )
    failSave(new Error('offline'))
    expect(await pending).toBe('off')
    expect(created?.unsubscribe).toHaveBeenCalled()
  })

  it('the saved address is recorded on save and cleared by Off and sign-out', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    const record = localStorage.getItem('cdcf_push_saved_endpoint')
    expect(JSON.parse(record ?? '{}').endpoint).toBe('https://push.example/1')
    await disablePush()
    expect(localStorage.getItem('cdcf_push_saved_endpoint')).toBeNull()
    await enablePush('en', 'a@example.org')
    expect(localStorage.getItem('cdcf_push_saved_endpoint')).not.toBe(record)
    await removeThisDevice(5000)
    expect(localStorage.getItem('cdcf_push_saved_endpoint')).toBeNull()
  })

  it('is kept when turning the switch on fails to save', async () => {
    permission = 'granted'
    await removeThisDevice(5000)
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/api/push/key'
        ? json({ key: 'BAAA' })
        : init?.method === 'POST'
          ? json({ code: 'push_disabled' }, 503)
          : json({ deleted: true })
    )
    expect(await enablePush('en', 'a@example.org')).toBe('off')
    expect(localStorage.getItem('cdcf_push_signed_out')).toBe('5000')
  })
})

describe('a re-save that lands after an Off', () => {
  it('is deleted again', async () => {
    permission = 'granted'
    subscription = sub()
    let finishPost: (r: Response) => void = () => {}
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') return json({ key: 'BAAA' })
      if (init?.method === 'POST')
        return new Promise<Response>((r) => (finishPost = r))
      return json({ deleted: true })
    })
    const refreshing = refreshPushSubscription('en')
    await vi.waitFor(() => expect(posts()).toHaveLength(1))
    await disablePush()
    finishPost(json({ saved: true }, 201))
    await refreshing
    const methods = fetchMock.mock.calls
      .filter(([u]) => u === '/api/push/subscriptions')
      .map(([, i]) => i?.method)
    expect(methods.at(-1)).toBe('DELETE')
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })
})

describe('an Off while a re-save is starting', () => {
  it('stops a re-save waiting for the server key', async () => {
    permission = 'granted'
    subscription = sub()
    let keyCalls = 0
    let giveKey: () => void = () => {}
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/push/key') {
        keyCalls += 1
        if (keyCalls === 1)
          return new Promise<Response>(
            (r) => (giveKey = () => r(json({ key: 'BAAA' })))
          )
        return json({ key: 'BAAA' })
      }
      if (init?.method === 'POST') return json({ saved: true }, 201)
      return json({ deleted: true })
    })
    const refreshing = refreshPushSubscription('en')
    await vi.waitFor(() => expect(keyCalls).toBe(1))
    await disablePush()
    giveKey()
    await refreshing
    expect(posts()).toHaveLength(0)
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })

  it('stops a re-save waiting for the subscription', async () => {
    permission = 'granted'
    const s = sub()
    subscription = s
    let giveSub: () => void = () => {}
    registration.pushManager.getSubscription.mockImplementationOnce(
      () => new Promise((r) => (giveSub = () => r(s)))
    )
    const refreshing = refreshPushSubscription('en')
    await vi.waitFor(() =>
      expect(registration.pushManager.getSubscription).toHaveBeenCalled()
    )
    await disablePush()
    giveSub()
    await refreshing
    expect(posts()).toHaveLength(0)
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })
})

describe('telling the switch', () => {
  it('announces a restoration', async () => {
    permission = 'granted'
    await enablePush('en', 'a@example.org')
    await removeThisDevice()
    const heard = vi.fn()
    window.addEventListener(PUSH_CHANGED_EVENT, heard)
    await refreshPushSubscription('en', 'a@example.org', later())
    window.removeEventListener(PUSH_CHANGED_EVENT, heard)
    expect(heard).toHaveBeenCalledTimes(1)
  })
})

describe('disablePush and removeThisDevice', () => {
  it('unsubscribes and deletes on the server', async () => {
    permission = 'granted'
    subscription = sub()
    const s = subscription
    expect(await disablePush()).toBe('off')
    const del = fetchMock.mock.calls.find(([, i]) => i?.method === 'DELETE')
    expect(del).toBeDefined()
    expect(JSON.parse(del?.[1].body)).toEqual({
      endpoint: 'https://push.example/1',
    })
    expect(s.unsubscribe).toHaveBeenCalled()
    expect(localStorage.getItem('cdcf_push_saved_at')).toBeNull()
  })

  it('unsubscribes locally before the DELETE resolves', async () => {
    subscription = sub()
    const s = subscription
    fetchMock.mockImplementation(() => new Promise(() => {}))
    void removeThisDevice()
    await new Promise((r) => setTimeout(r, 0))
    expect(s.unsubscribe).toHaveBeenCalled()
  })

  it('swallows a network error', async () => {
    subscription = sub()
    fetchMock.mockRejectedValue(new Error('offline'))
    await expect(removeThisDevice()).resolves.toBeUndefined()
  })

  it('resolves when unsupported', async () => {
    vi.stubGlobal('PushManager', undefined)
    await expect(removeThisDevice()).resolves.toBeUndefined()
  })
})
