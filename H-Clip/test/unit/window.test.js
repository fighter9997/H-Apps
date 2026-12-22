'use strict';
// Window and app-level behaviour, with main.js run on a stand-in for Electron
// (as in cancel.test.js):
// - Closing the window while clips were being found or exported quit the app and
//   dropped the work without a word. Now it asks first; the default keeps working.
// - Ctrl/Cmd + Plus / Minus / 0 zoom went away with the default menu.
// - A second launch brings the first window to the front.
// - A macOS iCloud Drive video that is not downloaded stalled reading with no progress.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-window-'));
const handlers = {};
const appEvents = {};
const asked = [];
let answer = 0; // the button the stand-in dialog presses
const wins = [];
const noop = () => {};

class FakeWindow {
  constructor() {
    this.events = {};
    this.wcEvents = {};
    this.closed = false;
    this.focused = 0;
    this.zoom = 0;
    this.webContents = {
      setWindowOpenHandler: noop,
      on: (ev, fn) => (this.wcEvents[ev] = fn),
      send: noop,
      getZoomLevel: () => this.zoom,
      setZoomLevel: (z) => (this.zoom = z),
    };
    wins.push(this);
  }
  loadFile() {}
  on(ev, fn) {
    this.events[ev] = fn;
  }
  close() {
    let prevented = false;
    if (this.events.close) this.events.close({ preventDefault: () => (prevented = true) });
    if (!prevented) this.closed = true;
    return !prevented;
  }
  isDestroyed() {
    return this.closed;
  }
  isMinimized() {
    return false;
  }
  restore() {}
  show() {}
  focus() {
    this.focused += 1;
  }
}

const fakeElectron = {
  app: {
    setPath: noop,
    getPath: () => userData,
    requestSingleInstanceLock: () => true,
    quit: noop,
    on: (ev, fn) => (appEvents[ev] = fn),
    whenReady: () => Promise.resolve(),
    getLocale: () => 'en-US',
    getVersion: () => '0.0.0',
    getGPUFeatureStatus: () => ({}),
  },
  BrowserWindow: FakeWindow,
  ipcMain: { handle: (name, fn) => (handlers[name] = fn) },
  dialog: {
    showMessageBox: async (_w, opts) => {
      asked.push(opts);
      return { response: answer };
    },
  },
  shell: {},
  nativeTheme: { shouldUseDarkColors: false },
  Menu: { setApplicationMenu: noop, buildFromTemplate: (t) => t },
  net: { fetch: () => Promise.reject(new Error('no network in tests')) },
};

// The video reader answers at once, or waits until the test calls release().
const ffmpeg = require('../../src/core/ffmpeg');
let hold = false;
let release = null;
const INFO = { width: 1280, height: 720, duration: 30, fps: 30, hasAudio: true, hdr: null, toSdr: false };
ffmpeg.probe = () => (hold ? new Promise((resolve) => (release = () => resolve(INFO))) : Promise.resolve(INFO));
const pipeline = require('../../src/core/pipeline');
const analyzed = [];
pipeline.analyze = async (o) => {
  analyzed.push(o.input);
  return { language: 'en', words: [], clips: [] };
};
const runner = require('../../src/core/runner');
const realRunAll = runner.runAll;
runner.runAll = async (jobs, o) => realRunAll([], o);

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
const win = () => wins[0];

test('zoom: Ctrl + Plus / Minus / 0 change the page zoom; other keys pass through', async () => {
  await tick(); // app ready: the window exists
  const key = win().wcEvents['before-input-event'];
  assert.equal(typeof key, 'function', 'the window listens for zoom keys');
  const ctrl = process.platform === 'darwin' ? { meta: true } : { control: true };
  const press = (k, code) => {
    let prevented = false;
    key({ preventDefault: () => (prevented = true) }, { type: 'keyDown', key: k, code, ...ctrl });
    return prevented;
  };
  assert.equal(press('=', 'Equal'), true);
  assert.equal(win().zoom, 0.5);
  press('+', 'NumpadAdd');
  assert.equal(win().zoom, 1);
  press('-', 'Minus');
  assert.equal(win().zoom, 0.5);
  press('0', 'Digit0');
  assert.equal(win().zoom, 0);
  // Copy and paste in text fields are left to the page.
  assert.equal(press('c', 'KeyC'), false);
  assert.equal(press('v', 'KeyV'), false);
  assert.equal(win().zoom, 0);
});

test('second launch: the first window comes to the front', async () => {
  await tick();
  const before = win().focused;
  appEvents['second-instance']();
  assert.equal(win().focused, before + 1);
  assert.equal(wins.length, 1, 'no second window');
});

test('close with nothing running: the window closes at once, no question', async () => {
  await tick();
  asked.length = 0;
  assert.equal(win().close(), true);
  assert.equal(asked.length, 0);
  win().closed = false; // the stand-in window is used again below
});

test('close while finding clips: asks first, and "Keep working" keeps the work going', async () => {
  await tick();
  asked.length = 0;
  answer = 0;
  hold = true;
  const run = handlers['analyze:start'](null, { path: video, language: 'en' });
  await tick();
  assert.equal(win().close(), false, 'the window stays while a job runs');
  await tick();
  assert.equal(asked.length, 1, 'one question');
  const q = asked[0];
  assert.equal(q.message, 'A job is running. Stop it and close?');
  assert.match(q.detail, /finding clips/);
  assert.deepEqual(q.buttons, ['Keep working', 'Stop and close']);
  assert.equal(q.defaultId, 0, 'Enter keeps working');
  assert.equal(q.cancelId, 0, 'Esc keeps working');
  assert.equal(win().closed, false);
  hold = false;
  release();
  await run; // not cancelled
  assert.equal(analyzed.length, 1);
});

test('close while exporting, Arabic interface: asks in Arabic', async () => {
  await tick();
  await handlers['settings:set'](null, { uiLang: 'ar' });
  const { createStore, projectId } = require('../../src/core/store');
  const st = fs.statSync(video);
  const id = projectId(video, st.size, st.mtimeMs);
  createStore(userData).saveProject({ id, path: video, name: 'talk.mp4', words: [], clips: [] });
  asked.length = 0;
  answer = 0;
  hold = true;
  const run = handlers['export:start'](null, { project: id, outDir: path.join(userData, 'out'), clips: [{ id: 'a', start: 0, end: 10, title: 'one' }] });
  await tick();
  assert.equal(win().close(), false);
  await tick();
  assert.equal(asked.length, 1);
  assert.match(asked[0].message, /توگفه/);
  assert.match(asked[0].detail, /يصدّر/);
  assert.equal(asked[0].buttons[0], 'خليه يكمل');
  hold = false;
  release();
  const r = await run;
  assert.notEqual(r.state, 'cancelled');
  await handlers['settings:set'](null, { uiLang: 'en' });
});

test('macOS: a video in iCloud Drive that is not downloaded is refused with a plain message', async (t) => {
  await tick();
  const realStat = fs.statSync;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => {
    fs.statSync = realStat;
    Object.defineProperty(process, 'platform', platform);
  });
  const cloud = path.join(userData, 'in-icloud.mp4');
  fs.writeFileSync(cloud, '');
  fs.statSync = (p, ...rest) => {
    const st = realStat(p, ...rest);
    if (p === cloud) return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: 734003200, blocks: 0 });
    // Windows reports no block count; a file there with data stands in for one on a Mac.
    if (st.size > 0 && !st.blocks) return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { blocks: Math.ceil(st.size / 512) });
    return st;
  };
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  const before = analyzed.length;
  await assert.rejects(handlers['video:open'](null, cloud), /NOT_DOWNLOADED/);
  await assert.rejects(handlers['analyze:start'](null, { path: cloud, language: 'en' }), /NOT_DOWNLOADED/);
  assert.equal(analyzed.length, before, 'nothing starts');
  // A downloaded file opens as before.
  const v = await handlers['video:open'](null, video);
  assert.equal(v.name, 'talk.mp4');
  // Off macOS an empty-looking (sparse) file is not taken for an iCloud one.
  Object.defineProperty(process, 'platform', { value: 'linux' });
  const s = await handlers['video:open'](null, cloud);
  assert.equal(s.name, 'in-icloud.mp4');
  // The refusal left no job behind: the next run is not "already running".
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  await handlers['analyze:start'](null, { path: video, language: 'en' });
});

test('close while finding clips: "Stop and close" stops the work and closes', async () => {
  await tick();
  asked.length = 0;
  answer = 1;
  hold = true;
  const before = analyzed.length;
  const run = assert.rejects(handlers['analyze:start'](null, { path: video, language: 'en' }), /Cancelled/);
  await tick();
  assert.equal(win().close(), false);
  await tick();
  await tick();
  assert.equal(asked.length, 1);
  assert.equal(win().closed, true, 'closed after the answer');
  release();
  await run;
  assert.equal(analyzed.length, before, 'listening does not start');
});

test.after(() => fs.rmSync(userData, { recursive: true, force: true }));
