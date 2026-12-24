// Colours the cut-out in a worker of its own: on a big photo and an old computer
// this takes seconds, and the window must go on answering.
import * as img from './imaging.js';

/** Runs in the worker: the photo and its mask in, the finished cut-out pixels
 *  and what later touch-ups need out. */
export function colour({ rgba, alpha, w, h }) {
  const px = new Uint8ClampedArray(rgba), a = alpha;
  const maps = img.colourMaps(px, a, w, h);
  img.cutPixels(px, px, a, maps, w, h);
  const k = Math.min(1, 256 / Math.max(w, h));
  const sw = Math.max(2, Math.round(w * k)), sh = Math.max(2, Math.round(h * k));
  return { px, maps, small: { a: img.resample(a, w, h, 1, sw, sh), w: sw, h: sh, k } };
}

const inWorker = typeof document === 'undefined' && typeof WorkerGlobalScope !== 'undefined';
if (inWorker) {
  self.onmessage = ({ data }) => {
    try {
      const r = colour(data), m = r.maps;
      self.postMessage({ id: data.id, r }, [r.px, m.F, m.B, m.tints, m.edge, r.small.a].map((x) => x.buffer));
    } catch (e) { self.postMessage({ id: data.id, error: String(e?.message || e) }); }
  };
}

let worker, ticket = 0;
const waiting = new Map();
/** `rgba` is given away; `alpha` is copied and stays with the caller. */
export function colourAside(rgba, alpha, w, h) {
  if (!worker) {
    worker = new Worker(new URL('./colour.js', import.meta.url), { type: 'module' });
    const lost = (why) => { worker?.terminate(); worker = null; for (const j of waiting.values()) j.no(Object.assign(new Error('memory'), { detail: why })); waiting.clear(); };
    worker.onmessage = ({ data }) => { const j = waiting.get(data.id); waiting.delete(data.id); if (data.error) j?.no(Object.assign(new Error('memory'), { detail: data.error })); else j?.ok(data.r); };
    worker.onerror = (e) => { e.preventDefault(); lost(e.message); };
  }
  const id = ++ticket;
  return new Promise((ok, no) => { waiting.set(id, { ok, no }); worker.postMessage({ id, rgba: rgba.buffer, alpha, w, h }, [rgba.buffer]); });
}
