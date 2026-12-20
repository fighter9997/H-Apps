'use strict';

const { distance } = require('./hash');

// How close two photos must be to count as look-alikes (bits out of 64).
const LEVELS = {
  strict: { ph: 4, dh: 6 },
  normal: { ph: 10, dh: 12 },
  loose: { ph: 16, dh: 20 },
};

// Groups files that have the same SHA-256. Each file: { id, digest }.
function exactGroups(files) {
  const by = new Map();
  for (const f of files) {
    if (!f.digest) continue;
    if (!by.has(f.digest)) by.set(f.digest, []);
    by.get(f.digest).push(f);
  }
  return [...by.values()].filter((g) => g.length > 1);
}

function aspectClose(a, b) {
  const ra = a.width / a.height;
  const rb = b.width / b.height;
  return Math.abs(ra - rb) / Math.max(ra, rb) <= 0.12;
}

function similar(a, b, lvl) {
  return aspectClose(a, b) && distance(a.ph, b.ph) <= lvl.ph && distance(a.dh, b.dh) <= lvl.dh;
}

function pop32(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Groups look-alike photos. Each item: { id, ph, dh, width, height }.
// Every member of a group is close to the group's first photo (no chains
// where A looks like B and B like C but A nothing like C).
function similarGroups(items, level = 'normal') {
  const lvl = LEVELS[level] || LEVELS.normal;
  const sorted = [...items].sort((a, b) => b.width * b.height - a.width * a.height || String(a.id).localeCompare(String(b.id)));
  const n = sorted.length;
  // Hashes as numbers, so 20,000 photos compare in a second or two.
  const ph = new Uint32Array(n * 2);
  const dh = new Uint32Array(n * 2);
  const ar = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const it = sorted[i];
    ph[2 * i] = parseInt(it.ph.slice(0, 8), 16);
    ph[2 * i + 1] = parseInt(it.ph.slice(8), 16);
    dh[2 * i] = parseInt(it.dh.slice(0, 8), 16);
    dh[2 * i + 1] = parseInt(it.dh.slice(8), 16);
    ar[i] = it.width / it.height;
  }
  const used = new Uint8Array(n);
  const groups = [];
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const p0 = ph[2 * i];
    const p1 = ph[2 * i + 1];
    const d0 = dh[2 * i];
    const d1 = dh[2 * i + 1];
    const g = [sorted[i]];
    for (let j = i + 1; j < n; j++) {
      if (used[j]) continue;
      if (pop32((p0 ^ ph[2 * j]) >>> 0) + pop32((p1 ^ ph[2 * j + 1]) >>> 0) > lvl.ph) continue;
      if (pop32((d0 ^ dh[2 * j]) >>> 0) + pop32((d1 ^ dh[2 * j + 1]) >>> 0) > lvl.dh) continue;
      if (Math.abs(ar[i] - ar[j]) / Math.max(ar[i], ar[j]) > 0.12) continue;
      used[j] = 1;
      g.push(sorted[j]);
    }
    used[i] = 1;
    if (g.length > 1) groups.push(g);
  }
  return groups;
}

// Which photo to keep in a group. Members: { id, width, height, size, mtimeMs, path }.
function pickKeeper(members, rule = 'best') {
  const px = (m) => (m.width || 0) * (m.height || 0);
  const cmp = {
    best: (a, b) => px(b) - px(a) || b.size - a.size || a.mtimeMs - b.mtimeMs || a.path.length - b.path.length || a.path.localeCompare(b.path),
    oldest: (a, b) => a.mtimeMs - b.mtimeMs || px(b) - px(a) || a.path.localeCompare(b.path),
    newest: (a, b) => b.mtimeMs - a.mtimeMs || px(b) - px(a) || a.path.localeCompare(b.path),
  }[rule] || null;
  if (!cmp) throw new Error('Unknown rule');
  return [...members].sort(cmp)[0].id;
}

module.exports = { exactGroups, similarGroups, pickKeeper, LEVELS, similar };
