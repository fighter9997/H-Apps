// Plainsy offline cache. Everything runs in the browser; this only stores the app's own files.
const CACHE = 'plainsy-v4';
const CORE = ['./', 'index.html', 'flutter_bootstrap.js', 'manifest.json', 'favicon.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  // Only the small shell here. Big files are cached after the app has
  // started (see the 'precache' message), so a first visit on a phone
  // is not slowed down by downloading every build variant at once.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(CORE.map((u) => cache.add(u)));
    self.skipWaiting();
  })());
});

// The page sends the files it actually loaded; they are cached one at a
// time so the network stays free for the person using the app.
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'precache' || !Array.isArray(data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const u of data.urls) {
      try {
        const url = new URL(u, self.location.href);
        if (url.origin !== self.location.origin) continue;
        if (await cache.match(url.href)) continue;
        const res = await fetch(url.href);
        if (res.ok) await cache.put(url.href, res);
      } catch (e) {
        // Skip it; it will be cached the next time it loads.
      }
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// Files whose names do not change between versions are fetched fresh first,
// so an update never mixes old and new parts. Hashed files are cached first.
const fresh = (url) => url.pathname.endsWith('/') || url.pathname.endsWith('index.html') ||
  url.pathname.endsWith('flutter_bootstrap.js') || url.pathname.endsWith('precache_manifest.json') ||
  url.pathname.includes('/canvaskit/') || url.pathname.endsWith('manifest.json');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !fonts) return;

  if (sameOrigin && (req.mode === 'navigate' || fresh(url))) {
    // Network first for the page shell, so updates arrive; cache when offline.
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone());
        return res;
      } catch (e) {
        const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
        if (hit) return hit;
        // Only a page load may fall back to the app shell, never a script.
        if (req.mode === 'navigate') return (await caches.match('index.html')) || Response.error();
        return Response.error();
      }
    })());
    return;
  }

  // Cache first for everything else, saving new files as they load.
  event.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      const cache = await caches.open(CACHE);
      cache.put(req, res.clone());
    }
    return res;
  })());
});
