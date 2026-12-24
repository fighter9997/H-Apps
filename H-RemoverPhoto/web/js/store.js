// Downloads the models in small checked parts and keeps them on the device.
// A cut connection costs at most one part: it waits, then goes on from there.
const CACHE = 'h-removerphoto-models-v1';
const STALL_MS = 20000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

async function sha256(buf) {
  return crypto.subtle ? hex(await crypto.subtle.digest('SHA-256', buf)) : null;
}

async function openCache() {
  // Private windows and full disks can refuse: the app then works from memory.
  try { return await caches.open(CACHE); } catch { return null; }
}

/** One request that gives up when no byte has come for 20 seconds. */
async function pull(url, onBytes) {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), STALL_MS);
  try {
    const res = await fetch(url, { signal: stop.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parts = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), STALL_MS);
      parts.push(value);
      size += value.length;
      onBytes(size);
    }
    const out = new Uint8Array(size);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  } finally { clearTimeout(timer); }
}

/** files: [{path, size, sha256}]. Returns them joined, in order, as one
 *  ArrayBuffer. `tell({done, total, waiting})` reports real progress. */
export async function getFiles(base, files, tell = () => {}) {
  const cache = await openCache();
  const total = files.reduce((n, f) => n + f.size, 0);
  const out = new Uint8Array(total);
  let done = 0;
  let o = 0;
  let missing = 0;
  const jobs = [];
  for (const f of files) {
    const at = o;
    o += f.size;
    // The name carries the checksum, so a changed model is a new file.
    const key = new URL(`${f.path}?${f.sha256.slice(0, 16)}`, base).href;
    jobs.push({ f, at, key });
  }
  for (const j of jobs) {
    const hit = cache && await cache.match(j.key);
    if (hit) {
      const buf = new Uint8Array(await hit.arrayBuffer());
      if (buf.length === j.f.size) { out.set(buf, j.at); done += buf.length; j.ok = true; }
    }
    if (!j.ok) missing++;
  }
  tell({ done, total, waiting: false, fromDisk: missing === 0 });
  for (const j of jobs) {
    if (j.ok) continue;
    for (let turn = 0; ; turn++) {
      try {
        const buf = await pull(j.key, (n) => tell({ done: done + Math.min(n, j.f.size), total, waiting: false }));
        if (buf.length !== j.f.size) throw new Error('short');
        const sum = await sha256(buf);
        if (sum && sum !== j.f.sha256) throw new Error('checksum');
        out.set(buf, j.at);
        if (cache) { try { await cache.put(j.key, new Response(buf)); } catch { /* disk full: go on from memory */ } }
        done += j.f.size;
        tell({ done, total, waiting: false });
        break;
      } catch (e) {
        // Wrong contents again and again is not a connection problem.
        if (turn >= 4 && /short|checksum|HTTP 4/.test(e.message)) throw new Error('download');
        tell({ done, total, waiting: true });
        await wait(Math.min(1000 * 1.6 ** turn, 8000));
      }
    }
  }
  return out.buffer;
}

export async function isReady(base, files) {
  const cache = await openCache();
  if (!cache) return false;
  for (const f of files) if (!(await cache.match(new URL(`${f.path}?${f.sha256.slice(0, 16)}`, base).href))) return false;
  return true;
}
/** Drop parts of older model versions. */
export async function tidy(base, files) {
  const cache = await openCache();
  if (!cache) return;
  const keep = new Set(files.map((f) => new URL(`${f.path}?${f.sha256.slice(0, 16)}`, base).href));
  for (const r of await cache.keys()) if (!keep.has(r.url)) await cache.delete(r);
}
