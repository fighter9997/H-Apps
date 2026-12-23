'use strict';

// Walks the folders the user picked and lists the photo files in them.
// Symbolic links and Windows junctions are never followed, so the walk can
// never leave the picked folders. Photo libraries managed by other apps
// (Apple Photos, Lightroom...) are skipped: removing files inside them would
// break those apps.

const fs = require('node:fs');
const path = require('node:path');

// Files we can look inside (decode) to find look-alikes.
const DECODABLE = ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif'];
// HEIC is decoded only where the system can (macOS). Everywhere else it, and
// camera RAW files, are matched only when they are byte-for-byte the same.
const HEIC = ['heic', 'heif'];
const RAW = ['dng', 'cr2', 'cr3', 'nef', 'nrw', 'arw', 'orf', 'rw2', 'raf', 'pef', 'srw'];
const IMAGE_EXT = [...DECODABLE, ...HEIC, ...RAW];

const SKIP_DIR_NAMES = new Set([
  'node_modules', '$recycle.bin', 'system volume information', '@eadir', '#recycle',
  '.trash', '.trashes', '.trash-1000', 'lost+found',
]);
const SKIP_DIR_SUFFIXES = ['.photoslibrary', '.photolibrary', '.migratedphotolibrary', '.aplibrary', '.lrdata', '.lrlibrary', '.app', '.bundle'];

function extOf(p) {
  return path.extname(p).slice(1).toLowerCase();
}

function isImage(p) {
  return IMAGE_EXT.includes(extOf(p));
}

function skipDir(name) {
  const n = name.toLowerCase();
  if (n.startsWith('.')) return true;
  if (SKIP_DIR_NAMES.has(n)) return true;
  return SKIP_DIR_SUFFIXES.some((s) => n.endsWith(s));
}

// True when `child` is `root` itself or somewhere inside it.
function isInside(root, child) {
  const rel = path.relative(root, child);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false; // another drive on Windows
  return rel !== '..' && !rel.startsWith(`..${path.sep}`);
}

// Resolves the picked folders, drops missing ones and folders that sit inside
// another picked folder (so no file is listed twice).
function normalizeRoots(roots) {
  const real = [];
  for (const r of roots) {
    if (typeof r !== 'string' || !r) continue;
    let rp;
    try {
      rp = fs.realpathSync.native(r);
      if (!fs.statSync(rp).isDirectory()) continue;
    } catch {
      continue;
    }
    if (!real.includes(rp)) real.push(rp);
  }
  real.sort((a, b) => a.length - b.length);
  const out = [];
  for (const r of real) if (!out.some((o) => isInside(o, r))) out.push(r);
  return out;
}

async function walk(roots, { signal, onProgress, maxFiles = 500000 } = {}) {
  const files = [];
  let dirs = 0;
  let skipped = 0;
  let cloudOnly = 0;
  const stack = [...roots];
  let last = 0;
  while (stack.length) {
    if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });
    const dir = stack.pop();
    let handle;
    try {
      handle = await fs.promises.opendir(dir);
    } catch {
      skipped++;
      continue;
    }
    dirs++;
    for await (const ent of handle) {
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        if (!skipDir(ent.name)) stack.push(full);
        continue;
      }
      if (!ent.isFile() || !isImage(ent.name) || ent.name.startsWith('._')) continue;
      let st;
      try {
        st = await fs.promises.lstat(full);
      } catch {
        skipped++;
        continue;
      }
      if (!st.isFile() || st.size === 0) continue;
      // macOS "Optimize Mac Storage": a photo kept only in iCloud has a size but no
      // blocks on disk. Reading it would download it (slow, or stuck with no internet),
      // so it is left out and counted.
      if (isCloudOnly(st)) {
        cloudOnly++;
        continue;
      }
      files.push({ path: full, name: ent.name, ext: extOf(ent.name), size: st.size, mtimeMs: Math.round(st.mtimeMs) });
      if (files.length >= maxFiles) return { files, dirs, skipped, cloudOnly, capped: true };
    }
    const now = Date.now();
    if (onProgress && now - last > 150) {
      last = now;
      onProgress({ phase: 'list', files: files.length, dirs });
    }
  }
  if (onProgress) onProgress({ phase: 'list', files: files.length, dirs });
  return { files, dirs, skipped, cloudOnly, capped: false };
}

function isCloudOnly(st, platform = process.platform) {
  return platform === 'darwin' && st.blocks === 0 && st.size > 0;
}

module.exports = { walk, isCloudOnly, normalizeRoots, isInside, isImage, skipDir, extOf, IMAGE_EXT, DECODABLE, HEIC, RAW };
