'use strict';

// The whole search: list photos, fingerprint them, group them.

const os = require('node:os');
const { walk, normalizeRoots, DECODABLE, HEIC } = require('./scan');
const { fileDigest, imageHash } = require('./hash');
const { exactGroups, similarGroups } = require('./group');
const { canDecodeHeic, heicToJpeg } = require('./heic');
const { mapLimit } = require('./pool');

function cacheKey(f) {
  return `${f.path}\u0000${f.size}\u0000${f.mtimeMs}`;
}

// opts: { roots, mode: 'exact'|'similar', level, signal, onProgress, cache: Map }
async function findDuplicates(opts) {
  const { mode = 'similar', level = 'normal', signal, onProgress = () => {}, cache = new Map() } = opts;
  const roots = normalizeRoots(opts.roots || []);
  if (!roots.length) throw new Error('No folders');
  const listed = await walk(roots, { signal, onProgress });
  const files = listed.files.map((f, i) => ({ ...f, id: i + 1 }));
  const cpu = Math.max(2, Math.min(8, (os.cpus() || []).length || 4));
  const errors = [];

  // 1. Exact copies: only files that share a size can be byte-for-byte equal.
  const bySize = new Map();
  for (const f of files) {
    if (!bySize.has(f.size)) bySize.set(f.size, []);
    bySize.get(f.size).push(f);
  }
  const needDigest = [...bySize.values()].filter((g) => g.length > 1).flat();
  let done = 0;
  await mapLimit(needDigest, 4, async (f) => {
    const c = cache.get(cacheKey(f));
    if (c && c.digest) f.digest = c.digest;
    else {
      try {
        f.digest = await fileDigest(f.path);
        cache.set(cacheKey(f), { ...(c || {}), digest: f.digest });
      } catch {
        errors.push({ path: f.path, error: 'read' });
      }
    }
    done++;
    if (done % 20 === 0 || done === needDigest.length) onProgress({ phase: 'exact', done, total: needDigest.length });
  }, signal);

  const exact = exactGroups(files);
  let groups;
  if (mode === 'exact') {
    groups = exact.map((g) => ({ kind: 'exact', members: g }));
  } else {
    // 2. Look-alikes: fingerprint one file per set of exact copies.
    const copiesOf = new Map(); // representative id -> exact copies
    const skip = new Set();
    for (const g of exact) {
      copiesOf.set(g[0].id, g);
      for (const f of g.slice(1)) skip.add(f.id);
    }
    const heicOk = canDecodeHeic();
    const decodable = files.filter((f) => !skip.has(f.id) && (DECODABLE.includes(f.ext) || (heicOk && HEIC.includes(f.ext))));
    done = 0;
    await mapLimit(decodable, cpu, async (f) => {
      const c = cache.get(cacheKey(f));
      if (c && c.ph) Object.assign(f, { ph: c.ph, dh: c.dh, width: c.width, height: c.height });
      else {
        try {
          const input = HEIC.includes(f.ext) ? await heicToJpeg(f.path, 512) : f.path;
          const h = await imageHash(input);
          Object.assign(f, h);
          cache.set(cacheKey(f), { ...(c || {}), ...h });
        } catch {
          errors.push({ path: f.path, error: 'decode' });
        }
      }
      done++;
      if (done % 10 === 0 || done === decodable.length) onProgress({ phase: 'similar', done, total: decodable.length });
    }, signal);
    const items = decodable.filter((f) => f.ph);
    const sim = similarGroups(items, level);
    const inSim = new Set();
    groups = [];
    for (const g of sim) {
      const members = g.flatMap((f) => copiesOf.get(f.id) || [f]);
      for (const m of members) inSim.add(m.id);
      const digests = new Set(members.map((m) => m.digest || `id${m.id}`));
      groups.push({ kind: digests.size === 1 ? 'exact' : 'similar', members });
    }
    // Exact copies that have no look-alikes (or can't be decoded, like RAW).
    for (const g of exact) if (!inSim.has(g[0].id)) groups.push({ kind: 'exact', members: g });
  }

  // Exact copies have the same pixels: share the size we found for one of them.
  for (const g of groups) {
    const known = g.members.find((m) => m.width);
    if (known) for (const m of g.members) if (!m.width && m.digest && m.digest === known.digest) Object.assign(m, { width: known.width, height: known.height });
  }

  groups.forEach((g, i) => {
    g.id = i + 1;
    g.members.sort((a, b) => a.path.localeCompare(b.path));
    g.extra = g.members.reduce((s, m) => s + m.size, 0) - Math.max(...g.members.map((m) => m.size));
  });
  groups.sort((a, b) => b.extra - a.extra || a.id - b.id);
  groups.forEach((g, i) => { g.id = i + 1; });
  return { roots, files, groups, scanned: files.length, errors, capped: listed.capped, cloudOnly: listed.cloudOnly || 0 };
}

module.exports = { findDuplicates, cacheKey };
