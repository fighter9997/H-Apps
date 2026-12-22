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
  // Cmd+M (minimize) worked with Electron's default menu; it lives in the Window menu.
  assert.ok(roles.includes('windowMenu'));
  // No View menu: it holds reload and the developer tools.
  assert.ok(!roles.includes('viewMenu'));
});
