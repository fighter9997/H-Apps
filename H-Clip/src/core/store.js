'use strict';

// Projects (one per video: its transcript and clips) and settings, kept as
// JSON files in the app's own data folder. Nothing leaves the computer.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function projectId(file, size, mtimeMs) {
  return crypto.createHash('sha1').update(`${path.resolve(file)}|${size}|${Math.round(mtimeMs)}`).digest('hex').slice(0, 16);
}

function writeJson(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, p);
}

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

function createStore(base) {
  const dir = path.join(base, 'projects');
  const settingsFile = path.join(base, 'settings.json');
  const file = (id) => {
    if (!/^[0-9a-f]{16}$/.test(String(id))) throw new Error('Bad project id');
    return path.join(dir, `${id}.json`);
  };
  return {
    saveProject(p) {
      writeJson(file(p.id), { ...p, updatedAt: Date.now() });
    },
    loadProject(id) {
      return readJson(file(id), null);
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
      writeJson(settingsFile, next);
      return next;
    },
  };
}

module.exports = { createStore, projectId };
