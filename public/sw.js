// Sini Mart offline cache: the apps open even without internet.
// Pages are served from cache and refreshed in the background, so a new version
// opens the next time the app starts — never in the middle of a sale.
// The shops app and the beta app live in different folders: each keeps its own cache.
const SCOPE = self.registration.scope
const CACHE = 'sinimart-v3 ' + SCOPE
const SHELL = ['./', './index.html', './pos.html', './backoffice.html', './cds.html', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './pos.webmanifest', './backoffice.webmanifest']
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())) })
self.addEventListener('activate', (e) => {
  // remove this folder's older caches (and the unscoped ones from before v3); leave the other folder's alone
  const mine = (k) => k.endsWith(' ' + SCOPE) || k === 'sinimart-v1' || k === 'sinimart-v2'
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && mine(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || !e.request.url.startsWith(SCOPE)) return // cloud sync & everything else: network only
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true })
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r }).catch(() => hit)
    return hit || net
  }))
})
