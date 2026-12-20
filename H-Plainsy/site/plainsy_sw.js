// Keeps Plainsy working offline. It replaces the older Flutter version's
// worker at the same address and deletes that version's caches.
// The build fills in CACHE and FILES.
const CACHE = '__CACHE__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE && key !== SHARE_CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

// Photos shared from another app (Android's Share menu, installed web app):
// kept in a cache the page empties, then the page opens.
const SHARE_CACHE = 'plainsy-shared';
const SHARE_PATH = new URL('./share-target', self.registration.scope).pathname;
const MAX_SHARED = 100;

async function receiveShare(req) {
  const home = new URL('./?shared=1', self.registration.scope).href;
  try {
    const form = await req.formData();
    const files = form.getAll('photos').filter((f) => f && typeof f !== 'string' && f.size > 0).slice(0, MAX_SHARED);
    const cache = await caches.open(SHARE_CACHE);
    for (const old of await cache.keys()) await cache.delete(old);
    let n = 0;
    for (const f of files) {
      const headers = { 'Content-Type': f.type || 'application/octet-stream', 'X-Name': encodeURIComponent(f.name || 'photo') };
      await cache.put(new Request(`./shared/${n++}`), new Response(f, { headers }));
    }
  } catch {
    // Open the app anyway; there is just nothing to take.
  }
  return Response.redirect(home, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.origin === location.origin && url.pathname === SHARE_PATH) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // Pages: the network first, so a new version shows at once.
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch {
        return (await caches.match('./', { ignoreSearch: true })) || (await caches.match('index.html')) || Response.error();
      }
    })());
    return;
  }
  // Files have the version in their names, so the cache is always right.
  event.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
