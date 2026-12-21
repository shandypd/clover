// Keeps the whole app on the device, so that it opens without a connection. The build fills in
// VERSION and FILES (see vite.config.ts). The data itself is in IndexedDB, not here.
const VERSION = 'development'
const FILES = []
const PREFIX = 'clover-'
const CACHE = PREFIX + VERSION

self.addEventListener('install', (event) => {
  // A new version takes over as soon as it is stored. The page shows it the next time it opens.
  event.waitUntil(
    caches
      .open(CACHE)
      // Past the browser's own cache, so that an old page is never stored beside new files.
      .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  // Every page is the app itself. Stored files first, so it opens at once, online or not.
  const key = request.mode === 'navigate' ? '/' : request
  event.respondWith(
    // Whatever headers the host varies by, the files are the same ones.
    caches
      .match(key, { cacheName: CACHE, ignoreVary: true })
      .then((stored) => stored ?? fetch(request)),
  )
})
