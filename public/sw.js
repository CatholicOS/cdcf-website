// Service worker for phone notifications. It only shows pushes and opens
// the page a notification points at; there is deliberately no fetch handler.
self.addEventListener('push', (event) => {
  let data = null
  try {
    data = event.data ? JSON.parse(event.data.text()) : null
  } catch {
    data = null
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {}
  // With userVisibleOnly, every push must show something.
  const title =
    typeof data.title === 'string' && data.title !== ''
      ? data.title
      : 'Catholic Digital Commons Foundation'
  event.waitUntil(
    self.registration.showNotification(title, {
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
  // Staging shares the backend, so pushes can carry another site's URL:
  // keep path, query and hash but never leave this origin.
  const url =
    target.origin === self.location.origin
      ? target.href
      : self.location.origin + target.pathname + target.search + target.hash
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((list) => {
        const open = list.find((c) => c.url === url)
        return open ? open.focus() : self.clients.openWindow(url)
      })
  )
})
