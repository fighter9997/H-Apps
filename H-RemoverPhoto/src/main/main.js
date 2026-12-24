import { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, screen, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXT, safeName, withExt, writeNew, writeWhole } from './files.js';

const here = import.meta.dirname;
const pages = path.join(here, '..', 'renderer');
const CODE = 'https://github.com/fighter9997/H-Apps/tree/main/H-RemoverPhoto';
const FORMATS = Object.keys(EXT);

// Lets tests start each run with fresh settings.
if (process.env.H_REMOVERPHOTO_USER_DATA) app.setPath('userData', process.env.H_REMOVERPHOTO_USER_DATA);

let win = null;
let unsaved = false;
let words = null;
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

// The window's page comes from the app itself, at app://photo/. The headers let
// the AI use several processor cores (a browser engine asks for them).
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2' };
async function serve(request) {
  const { host, pathname } = new URL(request.url);
  const file = path.join(pages, path.normalize(decodeURIComponent(pathname)));
  if (host !== 'photo' || !file.startsWith(pages + path.sep)) return new Response(null, { status: 404 });
  try {
    const r = await net.fetch(pathToFileURL(file).href);
    return new Response(r.body, { headers: {
      'Content-Type': TYPES[path.extname(file).slice(1)] || 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
    } });
  } catch { return new Response(null, { status: 404 }); }
}

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const mac = process.platform === 'darwin';
  const chosen = app.commandLine.getSwitchValue('lang');
  const start = { system: mac ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux', version: app.getVersion(), languages: [chosen, ...app.getPreferredSystemLanguages(), app.getLocale()].filter(Boolean) };
  win = new BrowserWindow({
    width: Math.min(1440, Math.round(width * 0.94)),
    height: Math.min(900, Math.round(height * 0.94)),
    minWidth: Math.min(960, width),
    minHeight: Math.min(600, height),
    show: false,
    title: 'H! RemoverPhoto',
    backgroundColor: '#0B0C10',
    icon: path.join(here, '..', '..', 'resources', 'icon.png'),
    titleBarStyle: 'hidden',
    // The bar leaves room for the window's own buttons, on the right too where the Mac speaks Arabic.
    ...(mac ? { trafficLightPosition: { x: 14, y: 13 }, titleBarOverlay: true } : { titleBarOverlay: { color: '#00000000', symbolColor: '#B7B1A6', height: 39 } }),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      additionalArguments: [`--h-start=${JSON.stringify(start)}`],
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false,
      // The AI goes on while the window is behind another one.
      backgroundThrottling: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  const page = win.webContents;
  // Nothing leaves this computer: no address opens.
  page.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, answer) => answer({ cancel: true }));
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', (e) => e.preventDefault());
  page.session.setPermissionRequestHandler((_c, what, answer) => answer(what === 'clipboard-sanitized-write'));
  page.session.setPermissionCheckHandler((_c, what) => what === 'clipboard-sanitized-write');
  // If the window's page dies (out of memory on a weak computer, a fault in the
  // graphics driver), it would stay an empty frame: load it again.
  page.on('render-process-gone', (_e, d) => {
    console.error('H! RemoverPhoto: window page stopped:', d.reason);
    unsaved = false;
    if (d.reason !== 'clean-exit') setTimeout(() => { if (win && !win.isDestroyed()) page.reload(); }, 500);
  });
  win.on('close', (e) => {
    if (!unsaved) return;
    const answer = dialog.showMessageBoxSync(win, { type: 'warning', message: words.closeAsk, detail: words.closeText, buttons: [words.closeStay, words.closeGo], defaultId: 0, cancelId: 0, noLink: true });
    if (answer !== 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; unsaved = false; });
  win.loadURL('app://photo/index.html');
}

// macOS always shows a menu: keep only what a person uses, without Reload, which
// would throw away the work on screen, or the developer tools. Undo is the app's own.
function macMenu() {
  const ar = app.getLocale().toLowerCase().startsWith('ar');
  return Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: ar ? 'تعديل' : 'Edit', submenu: [{ role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: ar ? 'النافذة' : 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }, { type: 'separator' }, { role: 'front' }] },
  ]);
}

ipcMain.on('words', (_e, w) => { words = w; });
ipcMain.on('unsaved', (_e, yes) => { unsaved = !!yes; });
ipcMain.on('code', () => shell.openExternal(CODE));

// The page never sees or names a place on the disk: it gets a ticket for the
// place the person picked, and may only write there.
const places = new Map();
let last = null;
const ticket = (place) => { const id = crypto.randomUUID(); places.set(id, place); return id; };
const folder = () => last || app.getPath('pictures');
ipcMain.handle('pick:file', async (_e, name, format) => {
  if (!FORMATS.includes(format)) return null;
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(folder(), `${safeName(name)}.${EXT[format]}`), filters: [{ name: EXT[format].toUpperCase(), extensions: format === 'jpeg' ? ['jpg', 'jpeg'] : [format] }] });
  if (r.canceled || !r.filePath) return null;
  const file = withExt(r.filePath, format);
  last = path.dirname(file);
  // The system asked about replacing the name as typed. If the ending had to be
  // added, that question was about another file: then never replace one.
  return ticket(file === r.filePath ? { file } : { folder: last, as: path.basename(file, path.extname(file)) });
});
ipcMain.handle('pick:folder', async () => {
  const r = await dialog.showOpenDialog(win, { defaultPath: folder(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  last = r.filePaths[0];
  return ticket({ folder: last });
});
ipcMain.handle('write', async (_e, id, name, format, bytes) => {
  const place = places.get(id);
  if (!place || !FORMATS.includes(format)) return false;
  try {
    const data = Buffer.from(bytes);
    if (place.folder) place.last = await writeNew(place.folder, place.as || name, format, data);
    else await writeWhole(place.file, data);
    return true;
  } catch (e) { console.error('H! RemoverPhoto: could not save:', e.code || e.message); return false; }
});
ipcMain.on('reveal', (_e, id) => { const p = places.get(id); if (p) shell.showItemInFolder(p.file || p.last || p.folder); });

/** iPhone photos: macOS reads them itself; the page can't. */
ipcMain.handle('heic', async (_e, file) => {
  if (process.platform !== 'darwin' || !/\.hei[cf]$/i.test(file)) return null;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'h-removerphoto-')), out = path.join(dir, 'photo.jpg');
  try {
    await new Promise((ok, no) => execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '100', file, '--out', out], { timeout: 60000 }, (e) => (e ? no(e) : ok())));
    return await fs.readFile(out);
  } catch { return null; } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

app.whenReady().then(() => {
  // Before any window, or the engine fetches a spelling list from the internet.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);
  protocol.handle('app', serve);
  Menu.setApplicationMenu(process.platform === 'darwin' ? macMenu() : null);
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
