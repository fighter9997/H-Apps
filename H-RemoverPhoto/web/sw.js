// Keeps the app itself on the device, so it opens with no internet, and adds
// the headers that let the AI use every processor core on simple hosts.
const NAME = 'h-removerphoto-37782e4a72c5';
const SHELL = ["./app.css","./ar/","./en/","./fonts/cairo-ar-800.woff2","./fonts/cairo-la-800.woff2","./fonts/plex-ar-400.woff2","./fonts/plex-ar-600.woff2","./fonts/plex-hi-400.woff2","./fonts/plex-hi-600.woff2","./fonts/plex-hi-700.woff2","./fonts/plex-la-400.woff2","./fonts/plex-la-600.woff2","./hi/","./icons/apple-touch-icon.png","./icons/favicon.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-512.png","./icons/logo.png","./id/","./","./js/app.js","./js/i18n.js","./js/imaging.js","./js/photo.js","./js/store.js","./js/weights.js","./js/worker.js","./js/zip.js","./manifest.webmanifest","./models/models.json","./ort/ort-wasm-simd-threaded.mjs","./ort/ort.wasm.min.mjs","./pt/","./samples/bird-s.jpg","./samples/bird.jpg","./samples/dog-s.jpg","./samples/dog.jpg","./samples/hero-cut.webp","./samples/hero.jpg","./samples/horse-s.jpg","./samples/horse.jpg","./samples/vase-s.jpg","./samples/vase.jpg"];
const isolate = (r) => {
  if (!r || r.status === 0 || r.type === 'opaque') return r;
  const h = new Headers(r.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(NAME).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (/^h-removerphoto-(?!models)/.test(k) && k !== NAME) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // The model parts have their own checked store.
  if (/\/models\/[^/]+\/[^/]+\.\d+$/.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME);
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return isolate(hit);
    try { return isolate(await fetch(e.request)); } catch (err) {
      if (e.request.mode === 'navigate') { const home = await c.match(new URL('./', self.registration.scope)); if (home) return isolate(home); }
      throw err;
    }
  })());
});
