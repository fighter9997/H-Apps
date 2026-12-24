// Keeps the app itself on the device, so it opens with no internet, and adds
// the headers that let the AI use every processor core on simple hosts.
const NAME = 'h-removerphoto-{{version}}';
const SHELL = {{shell}};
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
