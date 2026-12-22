'use strict';
// Cancel pressed while the video is still being read (before listening or the
// export starts) was ignored: the task did not exist yet, so the press did nothing
// and the work started anyway. Reading the video can take seconds (a first run
// where antivirus checks ffmpeg, a slow USB drive or network folder).
// main.js runs here with a stand-in for Electron; the video reader is held open
// until the test lets it go.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-cancel-'));
const handlers = {};
const noop = () => {};
const fakeElectron = {
  app: {
    setPath: noop,
    getPath: () => userData,
    requestSingleInstanceLock: () => true,
    quit: noop,
    on: noop,
    whenReady: () => Promise.resolve(),
    getLocale: () => 'en',
    getVersion: () => '0.0.0',
    getGPUFeatureStatus: () => ({}),
  },
  BrowserWindow: class {
    constructor() {
      this.webContents = { setWindowOpenHandler: noop, on: noop, send: noop };
    }
    loadFile() {}
    on() {}
    isDestroyed() {
      return false;
    }
  },
  ipcMain: { handle: (name, fn) => (handlers[name] = fn) },
  dialog: {},
  shell: {},
  nativeTheme: { shouldUseDarkColors: false },
  Menu: { setApplicationMenu: noop, buildFromTemplate: (t) => t },
  net: { fetch: () => Promise.reject(new Error('no network in tests')) },
};

// The video reader: each call waits until the test calls release().
const ffmpeg = require('../../src/core/ffmpeg');
let release = null;
ffmpeg.probe = () => new Promise((resolve) => (release = () => resolve({ width: 1280, height: 720, duration: 30, fps: 30, hasAudio: true, hdr: null, toSdr: false })));
const pipeline = require('../../src/core/pipeline');
const analyzed = [];
pipeline.analyze = async (o) => {
  analyzed.push(o.input);
  return { language: 'en', words: [], clips: [] };
};
const runner = require('../../src/core/runner');
const exported = [];
const realRunAll = runner.runAll;
runner.runAll = async (jobs, o) => {
  exported.push(jobs.length);
  return realRunAll([], o);
};

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return fakeElectron;
  return realLoad.call(this, request, ...rest);
};
require('../../src/main/main');
Module._load = realLoad;
require('../../src/core/models').setFetch(null);

const video = path.join(userData, 'talk.mp4');
fs.writeFileSync(video, 'not really a video');
const tick = () => new Promise((r) => setImmediate(r));

test('Cancel while the video is still being read stops the analysis before it starts', async () => {
  await tick(); // app ready: the store exists
  const run = handlers['analyze:start'](null, { path: video, language: 'en' });
  await tick();
  await handlers['task:cancel']();
  release();
  await assert.rejects(run, /Cancelled/);
  assert.equal(analyzed.length, 0, 'listening must not start after Cancel');
  // The next run is not refused with "Something is already running".
  const again = handlers['analyze:start'](null, { path: video, language: 'en' });
  await tick();
  release();
  await again;
  assert.equal(analyzed.length, 1);
});

test('Cancel while the video is still being read stops the export before it starts', async () => {
  await tick();
  const { createStore, projectId } = require('../../src/core/store');
  const st = fs.statSync(video);
  const id = projectId(video, st.size, st.mtimeMs);
  createStore(userData).saveProject({ id, path: video, name: 'talk.mp4', words: [], clips: [] });
  const outDir = path.join(userData, 'out');
  const run = handlers['export:start'](null, { project: id, outDir, clips: [{ id: 'a', start: 0, end: 10, title: 'one' }] });
  await tick();
  await handlers['task:cancel']();
  release();
  const r = await run;
  assert.equal(r.state, 'cancelled');
  assert.equal(r.made, 0);
  assert.equal(exported.length, 0, 'no clip may be made after Cancel');
  // The next export runs.
  const again = handlers['export:start'](null, { project: id, outDir, clips: [{ id: 'a', start: 0, end: 10, title: 'one' }] });
  await tick();
  release();
  await again;
  assert.equal(exported.length, 1);
});

test.after(() => fs.rmSync(userData, { recursive: true, force: true }));
