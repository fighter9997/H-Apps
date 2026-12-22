'use strict';
// Electron's own English menu (File / Edit / View / Window / Help) showed on top of
// the window on Windows and Linux. Those systems get no menu bar; copy, paste and
// undo in text fields still work there without one. macOS needs a menu for
// Cmd+C / Cmd+V to reach a text field, so it keeps a small one with the Edit roles.
const test = require('node:test');
const assert = require('node:assert/strict');
const { menuTemplate } = require('../../src/main/menu');

test('menu: none on Windows and Linux', () => {
  assert.equal(menuTemplate('win32'), null);
  assert.equal(menuTemplate('linux'), null);
});

test('menu: macOS keeps the app menu and the Edit roles for copy and paste', () => {
  const t = menuTemplate('darwin');
  assert.ok(Array.isArray(t));
  const roles = t.map((m) => m.role);
  assert.ok(roles.includes('appMenu'));
  assert.ok(roles.includes('editMenu'));
  // Cmd+M (minimize) and Cmd+W (close) worked with Electron's default menu. Its
  // Window menu has Minimize but no Close (Cmd+W was in the File menu), so this
  // Window menu lists both.
  const w = t.find((m) => m.role === 'window');
  assert.ok(w, 'a Window menu');
  const items = w.submenu.map((i) => i.role);
  assert.ok(items.includes('minimize'), 'Cmd+M');
  assert.ok(items.includes('close'), 'Cmd+W');
  // No View menu: it holds reload and the developer tools.
  assert.ok(!roles.includes('viewMenu'));
});

const { zoomKey, zoomLevel, closePrompt } = require('../../src/main/menu');
const down = (o) => ({ type: 'keyDown', ...o });

test('zoom keys: Ctrl on Windows and Linux, Cmd on macOS, main keys and number pad', () => {
  for (const [pf, mod] of [['win32', { control: true }], ['linux', { control: true }], ['darwin', { meta: true }]]) {
    assert.equal(zoomKey(down({ key: '=', code: 'Equal', ...mod }), pf), 'in');
    assert.equal(zoomKey(down({ key: '+', code: 'Equal', shift: true, ...mod }), pf), 'in');
    assert.equal(zoomKey(down({ key: '+', code: 'NumpadAdd', ...mod }), pf), 'in');
    assert.equal(zoomKey(down({ key: '-', code: 'Minus', ...mod }), pf), 'out');
    assert.equal(zoomKey(down({ key: '-', code: 'NumpadSubtract', ...mod }), pf), 'out');
    assert.equal(zoomKey(down({ key: '0', code: 'Digit0', ...mod }), pf), 'reset');
    assert.equal(zoomKey(down({ key: '0', code: 'Numpad0', ...mod }), pf), 'reset');
    // Arabic layout: the key's place counts, not the letter it types.
    assert.equal(zoomKey(down({ key: '٠', code: 'Digit0', ...mod }), pf), 'reset');
  }
  // Cmd does not zoom on Windows, Ctrl does not on macOS; no zoom on key release or with Alt (AltGr).
  assert.equal(zoomKey(down({ key: '=', code: 'Equal', meta: true }), 'win32'), null);
  assert.equal(zoomKey(down({ key: '=', code: 'Equal', control: true }), 'darwin'), null);
  assert.equal(zoomKey({ type: 'keyUp', key: '=', code: 'Equal', control: true }, 'win32'), null);
  assert.equal(zoomKey(down({ key: '=', code: 'Equal', control: true, alt: true }), 'win32'), null);
  assert.equal(zoomKey(down({ key: '=', code: 'Equal' }), 'win32'), null);
});

test('zoom keys: copy, paste, undo, reload and developer tools are not taken', () => {
  for (const [key, code, extra] of [['c', 'KeyC'], ['v', 'KeyV'], ['x', 'KeyX'], ['z', 'KeyZ'], ['a', 'KeyA'], ['r', 'KeyR'], ['I', 'KeyI', { shift: true }], ['F5', 'F5'], ['F12', 'F12']]) {
    assert.equal(zoomKey(down({ key, code, control: true, ...extra }), 'win32'), null, key);
    assert.equal(zoomKey(down({ key, code, meta: true, ...extra }), 'darwin'), null, key);
  }
});

test('zoom level: half steps, kept in range, 0 resets', () => {
  assert.equal(zoomLevel(0, 'in'), 0.5);
  assert.equal(zoomLevel(0.5, 'out'), 0);
  assert.equal(zoomLevel(2, 'reset'), 0);
  assert.equal(zoomLevel(3, 'in'), 3);
  assert.equal(zoomLevel(-3, 'out'), -3);
});

test('close question: Arabic and English, first button keeps working', () => {
  for (const lang of ['ar', 'en']) {
    for (const kind of ['analyze', 'export']) {
      const q = closePrompt(kind, lang);
      assert.ok(q.message && q.detail, `${lang} ${kind}`);
      assert.equal(q.buttons.length, 2);
    }
  }
  assert.equal(closePrompt('export', 'en').buttons[0], 'Keep working');
  assert.equal(closePrompt('export', 'xx').message, closePrompt('export', 'en').message);
});
