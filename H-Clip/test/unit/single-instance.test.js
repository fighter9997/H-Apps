'use strict';
// A quick double-click on a slow PC starts H! Clip twice. The second copy called
// app.quit() but went on setting up: it registered its handlers, waited for
// "ready" and read the settings files while the first copy used them. It must stop
// before any of that. main.js runs here on a stand-in for Electron that refuses
// the single-instance lock.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const calls = { quit: 0, whenReady: 0, handle: 0, on: [], getPath: 0, windows: 0 };
const noop = () => {};
const fakeElectron = {
  app: {
    setPath: noop,
    getPath: () => {
      calls.getPath += 1;
      return '/nonexistent/h-clip-second-copy';
    },
    requestSingleInstanceLock: () => false,
    quit: () => (calls.quit += 1),
    on: (ev) => calls.on.push(ev),
    whenReady: () => {
      calls.whenReady += 1;
      return new Promise(noop);
    },
    getLocale: () => 'en',
  },
  BrowserWindow: class {
    constructor() {
      calls.windows += 1;
    }
  },
  ipcMain: { handle: () => (calls.handle += 1) },
  dialog: {},
  shell: {},
  nativeTheme: {},
  Menu: { setApplicationMenu: noop, buildFromTemplate: (t) => t },
  net: {},
};

test('second copy: quits before any other setup', () => {
  const realLoad = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return fakeElectron;
    return realLoad.call(this, request, ...rest);
  };
  try {
    require('../../src/main/main');
  } finally {
    Module._load = realLoad;
  }
  assert.equal(calls.quit, 1);
  assert.equal(calls.whenReady, 0, 'does not wait for ready (which reads the settings)');
  assert.equal(calls.handle, 0, 'registers no handlers');
  assert.deepEqual(calls.on, [], 'listens for no app events');
  assert.equal(calls.windows, 0);
});
