import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown) => void

const source = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8')
const handlers: Record<string, Handler> = {}
const showNotification = vi.fn(() => Promise.resolve())
const openWindow = vi.fn(() => Promise.resolve())
const matchAll = vi.fn(() => Promise.resolve([] as unknown[]))

beforeEach(() => {
  for (const k of Object.keys(handlers)) delete handlers[k]
  showNotification.mockClear()
  openWindow.mockClear()
  matchAll.mockReset()
  matchAll.mockResolvedValue([])
  const self = {
    registration: { showNotification },
    clients: { matchAll, openWindow },
    location: { origin: 'https://cdcf.example' },
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn
    },
  }
  vm.runInNewContext(source, { self, URL })
})

const pushEvent = (text: string | null) => {
  const waits: Promise<unknown>[] = []
  handlers.push({
    data: text === null ? null : { text: () => text },
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  })
  return Promise.all(waits)
}

const clickEvent = (url: unknown) => {
  const waits: Promise<unknown>[] = []
  const close = vi.fn()
  handlers.notificationclick({
    notification: { close, data: { url } },
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  })
  return Promise.all(waits).then(() => close)
}

describe('public/sw.js', () => {
  it('has no fetch handler', () => {
    expect(handlers.fetch).toBeUndefined()
  })

  it('shows the title, body, tag and url from a push', async () => {
    await pushEvent(
      JSON.stringify({
        title: 'New submission',
        body: 'Liturgy Helper',
        tag: 'cdcf-7',
        url: '/review/40',
      })
    )
    expect(showNotification).toHaveBeenCalledWith('New submission', {
      body: 'Liturgy Helper',
      tag: 'cdcf-7',
      data: { url: '/review/40' },
      icon: '/icon-192.png',
      badge: '/icon-192.png',
    })
  })

  it('shows nothing for malformed or empty data', async () => {
    await pushEvent('{not json')
    await pushEvent(null)
    await pushEvent('[]')
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('opens a same-origin url on click', async () => {
    const close = await clickEvent('/review/40')
    expect(close).toHaveBeenCalled()
    expect(openWindow).toHaveBeenCalledWith('https://cdcf.example/review/40')
  })

  it('focuses a client already at the url', async () => {
    const focus = vi.fn(() => Promise.resolve())
    matchAll.mockResolvedValue([
      { url: 'https://cdcf.example/review/40', focus },
    ])
    await clickEvent('/review/40')
    expect(focus).toHaveBeenCalled()
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('opens nothing for another origin', async () => {
    await clickEvent('https://evil.example/')
    expect(openWindow).not.toHaveBeenCalled()
  })
})
