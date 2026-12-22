'use strict';
// Saving must survive Windows antivirus holding the freshly written file for a
// moment (rename fails with EPERM / EBUSY / EACCES), and must never throw away
// the data it was given.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore, projectId } = require('../../src/core/store');

function busy(code) {
  return Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
}

// Makes fs.renameSync fail `times` times with `code`, then behave normally.
function flakyRename(t, times, code) {
  const real = fs.renameSync;
  const calls = { n: 0 };
  fs.renameSync = (...a) => {
    calls.n++;
    if (calls.n <= times) throw busy(code);
    return real(...a);
  };
  t.after(() => {
    fs.renameSync = real;
  });
  return calls;
}

function setup(t, opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-save-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const waits = [];
  const st = createStore(dir, { sleep: (ms) => waits.push(ms), ...opts });
  const id = projectId(path.join(dir, 'v.mp4'), 10, 1000);
  return { dir, st, id, waits };
}

for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
  test(`save waits and retries while antivirus holds the file (${code})`, (t) => {
    const { st, id, waits } = setup(t);
    const calls = flakyRename(t, 3, code);
    st.saveProject({ id, path: '/x/v.mp4', name: 'v.mp4', words: [{ w: 'long transcription' }] });
    assert.equal(calls.n, 4);
    assert.deepEqual(waits, [250, 250, 250]);
    assert.equal(st.loadProject(id).words[0].w, 'long transcription');
  });
}

test('settings save retries too', (t) => {
  const { st } = setup(t);
  flakyRename(t, 2, 'EPERM');
  assert.equal(st.setSettings({ uiLang: 'ar' }).uiLang, 'ar');
  assert.equal(st.getSettings().uiLang, 'ar');
});

test('save gives up after about 20 tries, keeps the data and says where', (t) => {
  const { dir, st, id, waits } = setup(t);
  st.saveProject({ id, path: '/x/v.mp4', name: 'old' });
  const calls = flakyRename(t, Infinity, 'EPERM');
  let err;
  try {
    st.saveProject({ id, path: '/x/v.mp4', name: 'new', words: [{ w: 'thirty minutes of work' }] });
  } catch (e) {
    err = e;
  }
  assert.ok(err, 'must throw so the caller can tell the user');
  assert.equal(err.code, 'H_CLIP_SAVE_FAILED');
  assert.equal(err.cause.code, 'EPERM');
  assert.equal(calls.n, 20);
  assert.equal(waits.length, 19);
  assert.match(err.message, /could not save/i);
  // The full new data is kept in the temp file named in the error.
  assert.ok(err.tempFile && err.message.includes(err.tempFile));
  const kept = JSON.parse(fs.readFileSync(err.tempFile, 'utf8'));
  assert.equal(kept.words[0].w, 'thirty minutes of work');
  assert.equal(path.dirname(err.tempFile), path.join(dir, 'projects'));
  // The older saved copy is untouched.
  assert.equal(st.loadProject(id).name, 'old');
});

test('a save that fails for another reason is not retried but still keeps the data', (t) => {
  const { st, id, waits } = setup(t);
  const calls = flakyRename(t, Infinity, 'ENOSPC');
  assert.throws(
    () => st.saveProject({ id, path: '/x/v.mp4', name: 'v.mp4' }),
    (e) => e.code === 'H_CLIP_SAVE_FAILED' && e.cause.code === 'ENOSPC' && fs.existsSync(e.tempFile),
  );
  assert.equal(calls.n, 1);
  assert.deepEqual(waits, []);
});

test('retry count and wait can be set', (t) => {
  const { st, id, waits } = setup(t, { retries: 3, retryDelayMs: 5 });
  const calls = flakyRename(t, Infinity, 'EBUSY');
  assert.throws(() => st.saveProject({ id, path: '/x/v.mp4', name: 'v.mp4' }), { code: 'H_CLIP_SAVE_FAILED' });
  assert.equal(calls.n, 3);
  assert.deepEqual(waits, [5, 5]);
});

test('the built-in wait really pauses between tries', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-save-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const st = createStore(dir, { retryDelayMs: 40 });
  flakyRename(t, 2, 'EPERM');
  const t0 = Date.now();
  st.setSettings({ theme: 'dark' });
  assert.ok(Date.now() - t0 >= 75, 'two waits of 40 ms');
  assert.equal(st.getSettings().theme, 'dark');
});
