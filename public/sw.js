// Keeps the app opening when signal drops. Always prefers the network, so updates arrive straight away.
const CACHE = 'next-charge-1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(clients.claim()))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return
  // The start page is one page whatever trip is in the address, so it is kept once and opens for any trip.
  const key = e.request.mode === 'navigate' && u.pathname === '/' ? '/' : e.request
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))) }
    return r
  }).catch(async () => (await caches.match(key)) ?? Response.error()))
})
