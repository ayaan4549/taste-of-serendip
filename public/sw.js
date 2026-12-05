// Service worker for kitchen dashboard notifications (new orders). It does not cache the website.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { body: event.data && event.data.text() } }
  const title = data.title || 'Taste of Serendip'
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'You have a new order.',
    icon: '/icon-192.png',
    badge: '/favicon-48.png',
    tag: data.tag || 'order',
    renotify: true,
    requireInteraction: true,
    data: { url: data.url || '/admin/live' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/admin/live'
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) {
      if (new URL(c.url).pathname.startsWith('/admin')) { await c.focus(); return c.navigate(url) }
    }
    return self.clients.openWindow(url)
  })())
})
