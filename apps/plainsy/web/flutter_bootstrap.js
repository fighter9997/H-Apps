{{flutter_js}}
{{flutter_build_config}}

// Offline support: Plainsy's own service worker. It is registered at once but
// downloads nothing big on install; the page hands it the files it really
// used after it has started, so the first load never competes for bandwidth.
const swReady = ('serviceWorker' in navigator)
  ? navigator.serviceWorker.register('plainsy_sw.js').then(() => navigator.serviceWorker.ready)
      .catch((e) => { console.warn('SW', e); return null; })
  : Promise.resolve(null);

function cacheWhatLoaded() {
  swReady.then((reg) => {
    if (!reg || !reg.active) return;
    const urls = performance.getEntriesByType('resource')
      .map((e) => e.name)
      .filter((u) => u.startsWith(location.origin) && !u.endsWith('.map'));
    reg.active.postMessage({ type: 'precache', urls: ['./', 'index.html', ...urls] });
  });
}

// If the app has not started after a while, say so on the splash and offer a
// clean reload that drops any old cached copy.
let started = false;
function showBootProblem(detail) {
  if (started) return;
  const splash = document.getElementById('splash');
  if (!splash || document.getElementById('boot-problem')) return;
  const box = document.createElement('div');
  box.id = 'boot-problem';
  box.innerHTML =
    '<p>التطبيق ما اشتغل بعد. اضغط الزر حتى نمسح النسخة القديمة ونحمّله من جديد.</p>' +
    '<p class="en">Plainsy has not started. Tap to clear the old copy and reload.</p>' +
    '<button type="button">إعادة التحميل · Reload</button>' +
    (detail ? '<pre></pre>' : '');
  if (detail) box.querySelector('pre').textContent = String(detail).slice(0, 300);
  box.querySelector('button').addEventListener('click', async () => {
    try {
      if ('serviceWorker' in navigator) {
        for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      }
      if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
    } finally {
      location.reload();
    }
  });
  splash.appendChild(box);
}
const watchdog = setTimeout(() => showBootProblem(''), 25000);
window.addEventListener('error', (e) => { if (!started) showBootProblem(e.message); });
window.addEventListener('unhandledrejection', (e) => {
  if (!started) showBootProblem(e.reason && (e.reason.message || e.reason));
});

_flutter.loader.load({
  onEntrypointLoaded: async (engineInitializer) => {
    try {
      const appRunner = await engineInitializer.initializeEngine();
      started = true;
      clearTimeout(watchdog);
      const splash = document.getElementById('splash');
      if (splash) splash.remove();
      await appRunner.runApp();
      setTimeout(cacheWhatLoaded, 2000);
    } catch (e) {
      console.error(e);
      showBootProblem(e && (e.message || e));
    }
  },
}).catch((e) => { console.error(e); showBootProblem(e && (e.message || e)); });
