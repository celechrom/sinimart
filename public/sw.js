// Sini Mart offline cache: the apps open even without internet.
// v4: pages (pos.html, backoffice.html…) come from the network first, so a till that
// opens the app always gets the newest build; when there is no internet (or it is very
// slow) the saved copy opens instead. Pictures and icons come from the cache.
// The shops app and the beta app live in different folders: each keeps its own cache.
const SCOPE = self.registration.scope
const CACHE = 'sinimart-v5 ' + SCOPE
const SHELL = ['./', './index.html', './pos.html', './backoffice.html', './cds.html', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './pos.webmanifest', './backoffice.webmanifest']
// v5: always past the browser's own cache (the host keeps pages for 10 minutes), so an update is really new
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())) })
self.addEventListener('activate', (e) => {
  // remove this folder's older caches (and the unscoped ones from before v3); leave the other folder's alone
  const mine = (k) => k.endsWith(' ' + SCOPE) || k === 'sinimart-v1' || k === 'sinimart-v2'
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && mine(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || !e.request.url.startsWith(SCOPE)) return // cloud sync & everything else: network only
  if (u.pathname.endsWith('/version.json')) return // "is there a newer build?" always asks the server
  const page = e.request.mode === 'navigate' || /\.html$|\/$/.test(u.pathname)
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const key = page ? u.origin + u.pathname : e.request // one saved copy per page, whatever ?v= was added
    const hit = await c.match(key, { ignoreSearch: true })
    // pages are checked with the server every time (no-cache = ask the server; it answers 'not changed' cheaply)
    const net = (page ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request)).then((r) => { if (r.ok) c.put(key, r.clone()); return r })
    if (!page) return hit || net.catch(() => hit)
    // pages: newest from the server, but never keep a till waiting more than 4 s for it
    if (!hit) return net
    return Promise.race([net.catch(() => hit), new Promise((ok) => setTimeout(() => ok(hit), 4000))])
  }))
})
