// Reminders on the device. Loaded into the service worker (vite.config.ts, importScripts).
self.addEventListener('push', (event) => {
  const { title, body } = event.data?.json() ?? {}
  event.waitUntil(self.registration.showNotification(title ?? 'Laree', { body: body ?? '', icon: 'pwa-192.png', tag: 'reminder' }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL('#/athlete/today', self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async (windows) => {
      const open = windows[0]
      if (!open) return self.clients.openWindow(url)
      // A tab this worker does not control yet cannot be moved, only shown.
      await open.navigate(url).catch(() => undefined)
      return open.focus()
    }),
  )
})
