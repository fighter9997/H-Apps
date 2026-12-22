'use strict';

// Windows and Linux get no menu bar: Electron's default one is English-only
// (File / Edit / View / Window / Help) and holds reload and the developer tools.
// Copy, paste, cut, undo and select-all still work in text fields there without
// a menu. macOS sends Cmd+C / Cmd+V / Cmd+Z to text fields only through the Edit
// menu's roles, so it keeps the app menu (About, Hide, Quit) and the Edit menu.
function menuTemplate(platform = process.platform) {
  if (platform !== 'darwin') return null;
  return [{ role: 'appMenu' }, { role: 'editMenu' }];
}

module.exports = { menuTemplate };
