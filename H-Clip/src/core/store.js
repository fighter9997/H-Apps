'use strict';

// Projects (one per video: its transcript and clips) and settings, kept as
// JSON files in the app's own data folder. Nothing leaves the computer.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { upgradeProject } = require('./edges');

function projectId(file, size, mtimeMs) {
  return crypto.createHash('sha1').update(`${path.resolve(file)}|${size}|${Math.round(mtimeMs)}`).digest('hex').slice(0, 16);
}

// Windows antivirus (Defender and others) often holds a file it just saw being
// written, so the rename fails for a moment with one of these codes.
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Writes to a temp file, then renames it over the old one, waiting and trying
// again while the file is held. If it still fails, the temp file is kept (it
// holds all of `data`) and the error names it, so nothing the caller passed is
// lost.
function writeJson(p, data, { retries = 20, retryDelayMs = 250, sleep = sleepSync } = {}) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(tmp, p);
      return;
    } catch (e) {
      if (BUSY.has(e.code) && attempt < retries) {
        sleep(retryDelayMs);
        continue;
      }
      throw Object.assign(new Error(`Could not save ${path.basename(p)} (${e.code || e.message}). Your work is kept in ${tmp}`), {
        code: 'H_CLIP_SAVE_FAILED',
        cause: e,
        file: p,
        tempFile: tmp,
      });
    }
  }
}

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

function createStore(base, saveOptions = {}) {
  const dir = path.join(base, 'projects');
  const settingsFile = path.join(base, 'settings.json');
  const file = (id) => {
    if (!/^[0-9a-f]{16}$/.test(String(id))) throw new Error('Bad project id');
    return path.join(dir, `${id}.json`);
  };
  return {
    saveProject(p) {
      writeJson(file(p.id), { ...p, updatedAt: Date.now() }, saveOptions);
    },
    loadProject(id) {
      return upgradeProject(readJson(file(id), null));
    },
    removeProject(id) {
      fs.rmSync(file(id), { force: true });
    },
    listProjects() {
      let names = [];
      try {
        names = fs.readdirSync(dir).filter((n) => /^[0-9a-f]{16}\.json$/.test(n));
      } catch {}
      return names
        .map((n) => readJson(path.join(dir, n), null))
        .filter(Boolean)
        .map((p) => ({ id: p.id, name: p.name, path: p.path, duration: p.duration, clips: (p.clips || []).length, language: p.language, updatedAt: p.updatedAt, missing: !fs.existsSync(p.path) }))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
    getSettings() {
      return readJson(settingsFile, {});
    },
    setSettings(patch) {
      const next = { ...readJson(settingsFile, {}), ...patch };
      writeJson(settingsFile, next, saveOptions);
      return next;
    },
  };
}

module.exports = { createStore, projectId };
