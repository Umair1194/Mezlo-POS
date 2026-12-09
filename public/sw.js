const shell = 'qr-table-shell-v4'
const assets = ['/pos','/app.js','/modules.js','/style.css','/icon.png','/icon-192.png','/manifest.webmanifest']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(shell).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== shell).map(key => caches.delete(key)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/g/')) return
  if (event.request.mode !== 'navigate' && !assets.includes(url.pathname)) return
  event.respondWith(fetch(event.request).catch(async () =>
    await caches.match(event.request.mode === 'navigate' ? '/pos' : event.request) || Response.error()
  ))
})
