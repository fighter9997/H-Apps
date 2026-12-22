'use strict';

// Windows and Linux get no menu bar: Electron's default one is English-only
// (File / Edit / View / Window / Help) and holds reload and the developer tools.
// Copy, paste, cut, undo and select-all still work in text fields there without
// a menu. macOS sends Cmd+C / Cmd+V / Cmd+Z to text fields only through the Edit
// menu's roles, so it keeps the app menu (About, Hide, Quit), the Edit menu and a
// Window menu. Electron's own macOS Window menu has no Close item (its Cmd+W sat in
// the File menu), so this one lists it: Cmd+M minimizes, Cmd+W closes the window.
function menuTemplate(platform = process.platform) {
  if (platform !== 'darwin') return null;
  return [
    { role: 'appMenu' },
    { role: 'editMenu' },
    { role: 'window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }, { type: 'separator' }, { role: 'front' }] },
  ];
}

// Page zoom keys, which came with Electron's default View menu: Ctrl (Cmd on macOS)
// with Plus, Minus or 0, on the main keys or the number pad. `code` is the key's
// place on the keyboard, so Arabic and other layouts work too. Returns 'in', 'out',
// 'reset' or null for any other key (copy, paste, reload, developer tools...).
function zoomKey(input, platform = process.platform) {
  if (!input || input.type !== 'keyDown' || input.alt) return null;
  const mod = platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta;
  if (!mod) return null;
  const { key, code } = input;
  if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') return 'in';
  if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') return 'out';
  if (key === '0' || code === 'Digit0' || code === 'Numpad0') return 'reset';
  return null;
}

// Half a step each press, as Electron's menu did, kept between about 58% and 173%.
const ZOOM_MIN = -3;
const ZOOM_MAX = 3;
function zoomLevel(current, step) {
  if (step === 'reset') return 0;
  const next = (Number(current) || 0) + (step === 'in' ? 0.5 : step === 'out' ? -0.5 : 0);
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next));
}

// The question asked when the window is closed while a job runs. Button 0 keeps
// working (the default, also Esc); button 1 stops the job and closes.
const CLOSE_TEXT = {
  ar: {
    message: 'اكو شغل بعده ماشي. توگفه وتسكّر؟',
    analyze: 'H! Clip دا يلگه أحلى اللحظات. إذا سكّرت هسه يوگف، ولازم تبدي من جديد.',
    export: 'H! Clip دا يصدّر المقاطع. المقاطع اللي خلصت تبقى، والباقي ما يكمل.',
    buttons: ['خليه يكمل', 'وگّفه وسكّر'],
  },
  en: {
    message: 'A job is running. Stop it and close?',
    analyze: 'H! Clip is finding clips. If you close now it stops, and you have to start again.',
    export: 'H! Clip is exporting clips. Clips already saved stay; the rest are not made.',
    buttons: ['Keep working', 'Stop and close'],
  },
};
function closePrompt(kind, lang) {
  const t = CLOSE_TEXT[lang] || CLOSE_TEXT.en;
  return { message: t.message, detail: t[kind] || '', buttons: t.buttons.slice() };
}

module.exports = { menuTemplate, zoomKey, zoomLevel, closePrompt };
