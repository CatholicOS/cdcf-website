// Service worker for phone notifications. It only shows pushes and opens
// the page a notification points at; there is deliberately no fetch handler.
self.addEventListener('push', (event) => {
  let data = null
  try {
    data = event.data ? JSON.parse(event.data.text()) : null
  } catch {
    data = null
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return
  if (typeof data.title !== 'string' || data.title === '') return
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      data: { url: typeof data.url === 'string' ? data.url : '/' },
      icon: '/icon-192.png',
      badge: '/icon-192.png',
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  let target
  try {
    target = new URL(event.notification.data.url, self.location.origin)
  } catch {
    return
  }
  if (target.origin !== self.location.origin) return
  const url = target.href
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((list) => {
        const open = list.find((c) => c.url === url)
        return open ? open.focus() : self.clients.openWindow(url)
      })
  )
})
