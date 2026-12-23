'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { findDuplicates } = require('../core/finder');
const { moveToTrash, checkRequest, volumeHasTrash } = require('../core/trash');
const { thumbnail } = require('../core/hash');
const { heicToJpeg, canDecodeHeic } = require('../core/heic');
const { loadCache, saveCache } = require('../core/cache');
const { DECODABLE, HEIC, normalizeRoots } = require('../core/scan');
const { pickKeeper } = require('../core/group');

// Lets tests start each run with fresh settings.
if (process.env.H_TWINS_USER_DATA) app.setPath('userData', process.env.H_TWINS_USER_DATA);

let win = null;
let scanCtrl = null;
let busyTrash = false;
// The last scan. The window only ever refers to photos by their id in here,
// so it can never point the app at a file the scan didn't find.
let last = null;
let cache = null;
const cacheFile = () => path.join(app.getPath('userData'), 'fingerprints.json');

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 880,
    minWidth: 920,
    minHeight: 640,
    title: 'H! Twins',
    backgroundColor: '#111317',
    icon: path.join(__dirname, '..', '..', 'resources', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // If the window's page dies (out of memory on a weak PC, a GPU fault), it would stay
  // an empty frame. Stop the running scan and load the page again: nothing was moved.
  win.webContents.on('render-process-gone', (_e, d) => {
    console.error('H! Twins: window page stopped:', d.reason);
    if (scanCtrl) scanCtrl.abort();
    if (d.reason !== 'clean-exit' && win && !win.isDestroyed()) setTimeout(() => win && !win.isDestroyed() && win.webContents.reload(), 500);
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function macMenu(l) {
  const ar = l === 'ar';
  return [
    { role: 'appMenu' },
    { label: ar ? 'تعديل' : 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: ar ? 'النافذة' : 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }, { type: 'separator' }, { role: 'front' }] },
  ];
}

function lang() {
  const arg = process.argv.find((a) => a.startsWith('--lang='));
  if (arg && ['ar', 'en'].includes(arg.slice(7))) return arg.slice(7);
  return app.getLocale().toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

const TEXT = {
  ar: {
    title: 'نقل للسلة',
    msg: (n, size) => `راح أنقل ${n === 1 ? 'صورة وحدة' : n === 2 ? 'صورتين' : n <= 10 ? `${n} صور` : `${n} صورة`} (${size}) لسلة المحذوفات.`,
    detail: 'تگدر ترجعهن من السلة إذا غيرت رأيك. باقي الصور تبقى بمكانها.',
    ok: 'انقلهن للسلة',
    cancel: 'إلغاء',
    pick: 'اختار فولدر الصور',
  },
  en: {
    title: 'Move to Trash',
    msg: (n, size) => `Move ${n} photo${n === 1 ? '' : 's'} (${size}) to the Trash?`,
    detail: 'You can put them back from the Trash if you change your mind. Every other photo stays where it is.',
    ok: 'Move to Trash',
    cancel: 'Cancel',
    pick: 'Choose a photo folder',
  },
};

function fmtSize(bytes, l) {
  const u = l === 'ar' ? ['بايت', 'ك.ب', 'م.ب', 'گ.ب'] : ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i ? v.toFixed(1) : v} ${u[i]}`;
}

function memberView(m) {
  return { id: m.id, name: m.name, dir: path.dirname(m.path), ext: m.ext, size: m.size, mtimeMs: m.mtimeMs, width: m.width || 0, height: m.height || 0 };
}

ipcMain.handle('app:info', () => ({ locale: app.getLocale(), version: app.getVersion(), lang: lang(), forced: process.argv.some((a) => a.startsWith('--lang=')), heic: canDecodeHeic(), platform: process.platform }));

ipcMain.handle('folder:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: TEXT[lang()] ? TEXT[lang()].pick : TEXT.en.pick, properties: ['openDirectory', 'multiSelections'] });
  if (r.canceled || !r.filePaths.length) return [];
  return normalizeRoots(r.filePaths);
});

ipcMain.handle('folder:check', (_e, p) => {
  // A folder dropped on the window.
  const roots = normalizeRoots([String(p || '')]);
  return roots[0] || null;
});

ipcMain.handle('scan:start', async (e, o) => {
  if (scanCtrl) throw new Error('A scan is already running');
  if (busyTrash) throw new Error('Busy');
  const roots = normalizeRoots(Array.isArray(o && o.roots) ? o.roots.map(String) : []);
  if (!roots.length) throw new Error('No folders');
  const mode = o.mode === 'exact' ? 'exact' : 'similar';
  const level = ['strict', 'normal', 'loose'].includes(o.level) ? o.level : 'normal';
  if (!cache) cache = loadCache(cacheFile());
  scanCtrl = new AbortController();
  last = null;
  const send = (p) => {
    if (!e.sender.isDestroyed()) e.sender.send('scan:progress', p);
  };
  try {
    const r = await findDuplicates({ roots, mode, level, signal: scanCtrl.signal, onProgress: send, cache });
    try {
      saveCache(cacheFile(), cache);
    } catch {
      // the cache only makes the next scan faster
    }
    last = { roots: r.roots, byId: new Map(r.files.map((f) => [f.id, f])), groups: r.groups };
    return {
      roots: r.roots,
      scanned: r.scanned,
      capped: r.capped,
      cloudOnly: r.cloudOnly,
      errors: r.errors.length,
      groups: r.groups.map((g) => ({ id: g.id, kind: g.kind, extra: g.extra, members: g.members.map(memberView) })),
    };
  } catch (err) {
    if (err.cancelled) return { cancelled: true };
    throw err;
  } finally {
    scanCtrl = null;
  }
});

ipcMain.handle('scan:cancel', () => {
  if (scanCtrl) scanCtrl.abort();
  return true;
});

function fileOf(id) {
  if (!last) throw new Error('No scan');
  const f = last.byId.get(Number(id));
  if (!f) throw new Error('Unknown photo');
  return f;
}

async function imageInput(f, size) {
  if (HEIC.includes(f.ext)) return heicToJpeg(f.path, Math.max(size, 256));
  if (!DECODABLE.includes(f.ext)) throw new Error('No preview');
  return f.path;
}

ipcMain.handle('photo:thumb', async (_e, id, size) => {
  const f = fileOf(id);
  const s = Math.max(64, Math.min(2000, Number(size) || 320));
  try {
    return await thumbnail(await imageInput(f, s), s, s > 600 ? 86 : 76);
  } catch {
    return null;
  }
});

ipcMain.handle('photo:show', (_e, id) => {
  const f = fileOf(id);
  if (f.gone || !fs.existsSync(f.path)) throw new Error('missing');
  shell.showItemInFolder(f.path);
  return true;
});

// Which photo to keep in every group, for the "mark the extras" button.
ipcMain.handle('keepers', (_e, rule) => {
  if (!last) throw new Error('No scan');
  const out = {};
  for (const g of last.groups) {
    const left = g.members.filter((m) => !m.gone);
    if (left.length > 1) out[g.id] = pickKeeper(left, String(rule));
  }
  return out;
});

// Windows only: what kind of drive a path is on (Fixed, Removable, Network...).
// Asked once per drive letter for each move, whether or not the drive has a
// $RECYCLE.BIN folder: Windows goes by the kind of drive. Only "Fixed" counts;
// if PowerShell can't answer, an existing $RECYCLE.BIN folder is the fallback.
function driveTypeAsker() {
  const seen = new Map();
  return (root) => {
    const letter = String(root).slice(0, 1).toUpperCase();
    if (!/^[A-Z]$/.test(letter)) return Promise.resolve('Unknown');
    if (!seen.has(letter)) {
      seen.set(letter, new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `([System.IO.DriveInfo]'${letter}:').DriveType`], { timeout: 15000, windowsHide: true }, (err, out) => resolve(err ? 'Unknown' : String(out).trim()));
      }));
    }
    return seen.get(letter);
  };
}

ipcMain.handle('trash', async (_e, ids) => {
  if (!last) throw new Error('No scan');
  if (scanCtrl || busyTrash) throw new Error('Busy');
  busyTrash = true;
  try {
    const l = TEXT[lang()] ? lang() : 'en';
    // Same checks the move does, so the question never names something we would refuse.
    const list = checkRequest(ids, last);
    const total = list.reduce((s, id) => s + last.byId.get(id).size, 0);
    // The question comes from here, not from the window, so nothing is moved
    // without the person saying yes in a system dialog.
    const answer = await dialog.showMessageBox(win, {
      type: 'warning',
      title: TEXT[l].title,
      message: TEXT[l].msg(list.length, fmtSize(total, l)),
      detail: TEXT[l].detail,
      buttons: [TEXT[l].cancel, TEXT[l].ok],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (answer.response !== 1) return { cancelled: true };
    const driveType = driveTypeAsker();
    const res = await moveToTrash(list, last, (p) => shell.trashItem(p), { canTrash: (p) => volumeHasTrash(p, { driveType }) });
    return {
      moved: res.moved.map((m) => ({ id: m.id, size: m.size })),
      failed: res.failed.map((f) => ({ id: f.id, name: path.basename(f.path), dir: path.dirname(f.path), reason: f.reason })),
    };
  } finally {
    busyTrash = false;
  }
});

app.whenReady().then(() => {
  // Windows and Linux: no menu bar. macOS always shows one: keep only what a person uses
  // (About, Hide, Quit, copy and paste, the window), without Reload, which would throw
  // away a finished scan, or the developer tools.
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  else Menu.setApplicationMenu(Menu.buildFromTemplate(macMenu(lang())));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (scanCtrl) scanCtrl.abort();
  if (process.platform !== 'darwin') app.quit();
});
