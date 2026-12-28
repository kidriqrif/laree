// Reminders on the device. Loaded into the service worker (vite.config.ts, importScripts).
self.addEventListener('push', (event) => {
  const { title, body } = event.data?.json() ?? {}
  // One at a time in the tray. Without renotify, a new one would replace yesterday's without a sound.
  const options = { body: body ?? '', icon: 'pwa-192.png', tag: 'reminder', renotify: true }
  event.waitUntil(self.registration.showNotification(title ?? 'Laree', options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(([open]) =>
      // An open window stays on its page: someone may be typing there.
      open ? open.focus() : self.clients.openWindow(new URL('#/athlete/today', self.registration.scope).href),
    ),
  )
})
