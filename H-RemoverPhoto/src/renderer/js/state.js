// What the app is doing right now, shared by its parts.
export const $ = (id) => document.getElementById(id);
export const all = (q, el = document) => [...el.querySelectorAll(q)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const app = {
  photos: [], now: null, screen: 'home', tab: 'bg',
  together: true, // one look for every photo
  brush: 'erase', brushSize: 34, eraseSize: 44,
  zoom: { s: 1, x: 0, y: 0 }, comparing: false, wipe: null, hole: null, pointer: null, space: false,
};
export const newLook = () => ({ bg: { kind: 'none' }, blur: 5, shadow: 'none', frame: 'original', margin: 8, image: null });

/** Small notes that stay on this computer. */
export const notes = {
  get: (k) => localStorage.getItem(k),
  set: (k, v) => { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); },
};
