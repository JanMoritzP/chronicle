// Service worker: makes the app installable (needed for the share target) and lets it start without a connection.
// The app itself (the page, scripts, styles, fonts and icons) is kept here; the world's data and pages live in IndexedDB
// (store.ts, api.ts, lib/collab.ts). The server's API is never answered from here.
const SHELL = 'chronicle-shell-v1'

self.addEventListener('install', (e) => {
  self.skipWaiting()
  e.waitUntil(caches.open(SHELL).then((c) => c.add('/')).catch(() => {}))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('chronicle-') && k !== SHELL).map((k) => caches.delete(k)))),
  ]))
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  // the app's page: always the newest from the server, the kept one when there is no connection
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok && url.pathname === '/') { const copy = res.clone(); caches.open(SHELL).then((c) => c.put('/', copy)) }
      return res
    }).catch(() => caches.match('/').then((r) => r || Response.error())))
    return
  }

  // built files have their content in their name, so a kept one is always right
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)) }
      return res
    })))
    return
  }

  // fonts, icons and the rest: the kept one at once, refreshed in the background
  e.respondWith(caches.match(req).then((hit) => {
    const fresh = fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)) }
      return res
    })
    return hit ? (fresh.catch(() => hit), hit) : fresh
  }))
})
