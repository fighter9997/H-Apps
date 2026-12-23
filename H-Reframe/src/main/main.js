'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { probe } = require('../core/ffmpeg');
const { planExport, planPreview } = require('../core/jobs');
const { runAll, runJob } = require('../core/runner');
const { parseSubtitles, decodeSubtitleFile, cutText } = require('../core/captions');
const { PLATFORMS } = require('../core/presets');

const VIDEO_EXT = ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'mts', 'm2ts', '3gp', 'wmv', 'flv', 'mpg', 'mpeg', 'ts'];
const SUB_EXT = ['srt', 'vtt'];

let win = null;
let exportCtrl = null;
let probeCtrl = null; // the video being read; a newer pick stops it
const allowedOpen = new Set(); // folders and files the app made or the user picked

// Lets tests start each run with fresh settings.
if (process.env.H_REFRAME_USER_DATA) app.setPath('userData', process.env.H_REFRAME_USER_DATA);

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    title: 'H! Reframe',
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
  // an empty frame. Stop the running export and load the page again.
  win.webContents.on('render-process-gone', (_e, d) => {
    console.error('H! Reframe: window page stopped:', d.reason);
    if (exportCtrl) exportCtrl.abort();
    if (probeCtrl) probeCtrl.abort();
    if (d.reason !== 'clean-exit' && win && !win.isDestroyed()) setTimeout(() => win && !win.isDestroyed() && win.webContents.reload(), 500);
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

// macOS always shows a menu: keep only what a person uses (About, Hide, Quit, copy
// and paste, the window), without Reload, which would throw away the work on screen,
// or the developer tools.
function macMenu() {
  const ar = String(app.getLocale() || '').toLowerCase().startsWith('ar');
  return [
    { role: 'appMenu' },
    { label: ar ? 'تعديل' : 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: ar ? 'النافذة' : 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }, { type: 'separator' }, { role: 'front' }] },
  ];
}

function checkFile(p, exts) {
  if (typeof p !== 'string' || !p) throw new Error('No file');
  const st = fs.statSync(p);
  if (!st.isFile()) throw new Error('Not a file');
  const ext = path.extname(p).slice(1).toLowerCase();
  if (exts && !exts.includes(ext)) throw new Error('This file type is not supported');
  return p;
}

function defaultOutDir() {
  let videos;
  try {
    videos = app.getPath('videos');
  } catch {
    videos = os.homedir();
  }
  return path.join(videos, 'H! Reframe');
}

ipcMain.handle('app:info', () => ({
  locale: app.getLocale(),
  version: app.getVersion(),
  platforms: PLATFORMS,
  defaultOutDir: defaultOutDir(),
}));

ipcMain.handle('video:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Video', extensions: VIDEO_EXT }] });
  if (r.canceled || !r.filePaths.length) return null;
  return r.filePaths[0];
});

ipcMain.handle('video:probe', async (e, p) => {
  checkFile(p, VIDEO_EXT);
  // A long screen recording with no length in its header is read through
  // once. Picking another video stops that, and the reading shows how far
  // it has got so the window never looks stuck.
  if (probeCtrl) probeCtrl.abort();
  const ctrl = new AbortController();
  probeCtrl = ctrl;
  try {
    const onMeasure = (seconds) => {
      if (!e.sender.isDestroyed()) e.sender.send('video:measuring', { path: p, seconds });
    };
    const info = await probe(p, { signal: ctrl.signal, onMeasure });
    return { path: p, url: pathToFileURL(p).href, name: path.basename(p), size: fs.statSync(p).size, info };
  } finally {
    if (probeCtrl === ctrl) probeCtrl = null;
  }
});

ipcMain.handle('subs:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Subtitles', extensions: SUB_EXT }] });
  if (r.canceled || !r.filePaths.length) return null;
  const p = checkFile(r.filePaths[0], SUB_EXT);
  if (fs.statSync(p).size > 5 * 1024 * 1024) throw new Error('Subtitle file is too big');
  const cues = parseSubtitles(decodeSubtitleFile(fs.readFileSync(p)));
  return { name: path.basename(p), cues };
});

ipcMain.handle('out:pick', async (_e, current) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: current || defaultOutDir() });
  if (r.canceled || !r.filePaths.length) return null;
  return r.filePaths[0];
});

function cleanOpts(o) {
  return {
    input: checkFile(o.input, VIDEO_EXT),
    info: o.info,
    platforms: Array.isArray(o.platforms) ? o.platforms.map(String) : [],
    framing: String(o.framing || 'blur'),
    focusX: Number(o.focusX),
    focusY: Number(o.focusY),
    trimStart: Number(o.trimStart) || 0,
    trimEnd: Number(o.trimEnd) || 0,
    cues: Array.isArray(o.cues) ? o.cues.slice(0, 20000).map((c) => ({ start: Number(c.start), end: Number(c.end), text: cutText(c.text, 500) })) : null,
    captionSize: ['small', 'medium', 'large'].includes(o.captionSize) ? o.captionSize : 'medium',
    writeSrt: Boolean(o.writeSrt),
    thumbnail: o.thumbnail ? { time: Number(o.thumbnail.time) || 0, title: cutText(o.thumbnail.title || '', 120) } : null,
    outDir: o.outDir ? String(o.outDir) : '',
    baseName: o.baseName ? String(o.baseName) : undefined,
  };
}

let previewSeq = 0;
ipcMain.handle('preview', async (_e, o) => {
  const seq = ++previewSeq;
  const opts = cleanOpts({ ...o, platforms: [o.platform], outDir: os.tmpdir() });
  const out = path.join(os.tmpdir(), `h-reframe-preview-${process.pid}-${seq}.jpg`);
  const plan = planPreview({ ...opts, platform: String(o.platform), time: Number(o.time) || 0, output: out });
  try {
    await runJob({ kind: 'preview', args: [...plan.args.slice(0, -1), '-q:v', '3', out], files: plan.files, output: out, duration: 0 });
    if (seq !== previewSeq) return null; // a newer preview was asked for
    return `data:image/jpeg;base64,${fs.readFileSync(out).toString('base64')}`;
  } finally {
    fs.rmSync(out, { force: true });
  }
});

ipcMain.handle('export:start', async (e, o) => {
  if (exportCtrl) throw new Error('An export is already running');
  const opts = cleanOpts(o);
  if (!opts.outDir) opts.outDir = defaultOutDir();
  fs.mkdirSync(opts.outDir, { recursive: true });
  const jobs = planExport(opts);
  allowedOpen.add(path.resolve(opts.outDir));
  exportCtrl = new AbortController();
  const send = (u) => {
    if (!e.sender.isDestroyed()) {
      e.sender.send('export:update', { index: u.index, total: u.total, kind: u.job.kind, platform: u.job.platform, part: u.job.part || null, file: path.basename(u.job.output), progress: u.progress, status: u.status, error: u.error || null });
    }
  };
  try {
    const results = await runAll(jobs, { onUpdate: send, signal: exportCtrl.signal });
    for (const r of results) if (r.ok) allowedOpen.add(path.resolve(r.output));
    return { outDir: opts.outDir, results: results.map((r) => ({ file: path.basename(r.output), path: r.output, ok: r.ok, error: r.error || null, cancelled: Boolean(r.cancelled) })) };
  } finally {
    exportCtrl = null;
  }
});

ipcMain.handle('export:cancel', () => {
  if (exportCtrl) exportCtrl.abort();
  return true;
});

ipcMain.handle('open:folder', async (_e, p) => {
  const abs = path.resolve(String(p));
  if (!allowedOpen.has(abs)) throw new Error('Not allowed');
  const err = await shell.openPath(abs);
  if (err) throw new Error(err);
  return true;
});

ipcMain.handle('open:item', (_e, p) => {
  const abs = path.resolve(String(p));
  if (!allowedOpen.has(abs)) throw new Error('Not allowed');
  shell.showItemInFolder(abs);
  return true;
});

app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  else Menu.setApplicationMenu(Menu.buildFromTemplate(macMenu()));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (exportCtrl) exportCtrl.abort();
  if (probeCtrl) probeCtrl.abort();
  if (process.platform !== 'darwin') app.quit();
});
