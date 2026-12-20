'use strict';

// Remembers fingerprints between scans so a second scan of the same folder is
// quick. Stored as JSON in the app's own data folder. Only file paths, sizes,
// dates and fingerprints are kept, never the photos.

const fs = require('node:fs');
const path = require('node:path');

const MAX = 300000;

function loadCache(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && data.v === 1 && Array.isArray(data.entries)) return new Map(data.entries);
  } catch {
    // no cache yet, or it is damaged: start fresh
  }
  return new Map();
}

function saveCache(file, map) {
  let entries = [...map.entries()];
  if (entries.length > MAX) entries = entries.slice(entries.length - MAX);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, entries }));
  fs.renameSync(tmp, file);
}

module.exports = { loadCache, saveCache };
