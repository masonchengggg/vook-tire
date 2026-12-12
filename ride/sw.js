const prefix = 'vook-ride-'
const version = prefix + '1'
const files = [
  './',
  './index.html',
  './ride.css',
  './ride.mjs',
  './model.mjs',
  './bike.svg',
  './mark.svg',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './manifest.webmanifest',
]
const urls = files.map((f) => new URL(f, self.registration.scope).href)
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      await cache.addAll(
        urls.map((url) => new Request(url, { cache: 'reload' })),
      )
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith(prefix) && k !== version) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const req = event.request,
    url = new URL(req.url)
  url.search = ''
  url.hash = ''
  if (req.method !== 'GET' || !urls.includes(url.href)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(version)
      const hit = await cache.match(url.href)
      if (hit) return hit
      const response = await fetch(req)
      if (response.ok) await cache.put(url.href, response.clone())
      return response
    })(),
  )
})
