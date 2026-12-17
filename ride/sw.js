const prefix = 'vook-ride-'
const version = prefix + '11'
const files = [
  './',
  './index.html',
  './ride.css',
  './ride.mjs',
  './model.mjs',
  './sl8.png',
  './mark.svg',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './manifest.webmanifest',
]
const urls = files.map((f) => new URL(f, self.registration.scope).href)
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      const older = (await caches.keys()).filter((k) =>
        ['4', '5', '6', '7', '8', '9', '10'].some((n) => k === prefix + n),
      )
      // The bike photo did not change since release 4. Avoid a 2 MB download
      // when upgrading an existing home-screen app on a slow connection.
      const photo = new URL('./sl8.png', self.registration.scope).href
      const cachedPhoto = older.length
        ? await caches.match(photo, { cacheName: older.at(-1) })
        : null
      await Promise.all(
        urls.map(async (url) => {
          // Never block offline calculations on a first-time photo download.
          // The fetch handler caches it when vehicle settings are opened.
          if (url === photo && !cachedPhoto?.ok) return
          const request = new URL(url)
          request.searchParams.set('v', version)
          const response =
            url === photo && cachedPhoto?.ok
              ? cachedPhoto
              : await fetch(request, { cache: 'reload' })
          if (!response.ok) throw Error('Asset unavailable')
          if (
            url.endsWith('/ride.mjs') &&
            !(await response.clone().text()).includes('SL8 Lab · v11')
          )
            throw Error('Version mismatch')
          await cache.put(url, response)
        }),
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
