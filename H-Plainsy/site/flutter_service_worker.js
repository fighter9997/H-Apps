// The older Flutter version could register a worker at this address.
// This one removes itself so it never serves old files.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(self.registration.unregister());
});
