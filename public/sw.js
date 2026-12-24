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
  const tag = typeof data.tag === 'string' ? data.tag : ''
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: tag || undefined,
      // A notification replacing one still on screen (same tag) alerts
      // again; browsers reject renotify without a tag.
      renotify: tag !== '',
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
  const own = self.location.origin
  let url = `${own}/`
  if (target.origin === own) {
    url = target.href
  } else if (target.protocol === 'https:' || target.protocol === 'http:') {
    try {
      // Assigning onto this origin's URL cannot change the host, even for a
      // path like //evil.example/p.
      const local = new URL(own)
      local.pathname = target.pathname
      local.search = target.search
      local.hash = target.hash
      if (local.origin === own) url = local.href
    } catch {
      /* fall back to the home page */
    }
  }
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((list) => {
        const open = list.find((c) => c.url === url)
        return open ? open.focus() : self.clients.openWindow(url)
      })
  )
})
