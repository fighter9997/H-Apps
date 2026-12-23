'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, Menu, net } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { probe } = require('../core/ffmpeg');
const { planClips, planClipPreview, SHAPES } = require('../core/clips');
const { runAll, runJob, exportOutcome } = require('../core/runner');
const { menuTemplate, zoomKey, zoomLevel, closePrompt } = require('./menu');
const { STYLE_IDS, STYLES } = require('../core/captions');
const { findHighlights } = require('../core/highlights');
const { fitClip, nudgeClip, EDGES } = require('../core/edges');
const { analyze, LENGTHS } = require('../core/pipeline');
const models = require('../core/models');
const engines = require('../core/engines');
const { createStore, projectId } = require('../core/store');

const VIDEO_EXT = ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'mts', 'm2ts', '3gp', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'mp3', 'm4a', 'wav'];

// Lets tests start each run with fresh settings and models.
if (process.env.H_CLIP_USER_DATA) app.setPath('userData', process.env.H_CLIP_USER_DATA);

// A second copy (a quick double-click on a slow PC) stops here, before it reads
// the settings files or sets anything up; the copy already running comes to the front.
// The lock is taken after userData is set: Electron keys it on that folder.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

let win = null;
let task = null; // { kind, ctrl } — one long task at a time
const allowedOpen = new Set();
let store;

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});

function base() {
  return process.env.H_CLIP_MODELS || app.getPath('userData');
}

function createWindow() {
  const s = store.getSettings();
  if (s.theme) nativeTheme.themeSource = s.theme;
  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 660,
    title: 'H! Clip',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b12' : '#f4f4fa',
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
  // Ctrl (Cmd on macOS) + Plus / Minus / 0 zoom the page. These lived in Electron's
  // default View menu, which is gone; no other shortcut of that menu (reload,
  // developer tools) comes back. Copy, paste and undo in text fields are untouched.
  win.webContents.on('before-input-event', (e, input) => {
    const step = zoomKey(input);
    if (!step) return;
    e.preventDefault();
    win.webContents.setZoomLevel(zoomLevel(win.webContents.getZoomLevel(), step));
  });
  // Closing the window (also Cmd+Q and Cmd+W on macOS) while clips are being found
  // or exported stopped that work without a word. Ask first; the default keeps working.
  let closeOk = false;
  let asking = false;
  win.on('close', (e) => {
    if (closeOk || !task || !['analyze', 'export'].includes(task.kind)) return;
    e.preventDefault();
    if (asking) return;
    asking = true;
    const t = closePrompt(task.kind, uiLang());
    dialog
      .showMessageBox(win, { type: 'warning', title: 'H! Clip', message: t.message, detail: t.detail, buttons: t.buttons, defaultId: 0, cancelId: 0, noLink: true })
      .then(({ response }) => {
        asking = false;
        if (response !== 1 || !win || win.isDestroyed()) return;
        closeOk = true;
        if (task) task.ctrl.abort();
        win.close();
      })
      .catch(() => {
        asking = false;
      });
  });
  // Windows is shutting down or signing out: no question, it would hold that up.
  win.on('session-end', () => {
    closeOk = true;
    if (task) task.ctrl.abort();
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // If the window's page dies (out of memory, a GPU fault), it would stay an
  // empty frame. Stop the running task (a model download continues from where
  // it stopped next time) and load the page again.
  win.webContents.on('render-process-gone', (_e, d) => {
    console.error('H! Clip: window page stopped:', d.reason);
    if (task) task.ctrl.abort();
    if (d.reason !== 'clean-exit' && win && !win.isDestroyed()) setTimeout(() => !win.isDestroyed() && win.webContents.reload(), 500);
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function uiLang() {
  const s = (store && store.getSettings()) || {};
  if (s.uiLang === 'ar' || s.uiLang === 'en') return s.uiLang;
  return String(app.getLocale() || '').toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

function checkFile(p, exts) {
  if (typeof p !== 'string' || !p) throw new Error('No file');
  const st = fs.statSync(p);
  if (!st.isFile()) throw new Error('Not a file');
  // macOS "Optimize Mac Storage": a video kept only in iCloud Drive has a size but no
  // data on this Mac. Reading it waits on the download with no progress, so stop here.
  if (process.platform === 'darwin' && st.blocks === 0 && st.size > 0) throw new Error('NOT_DOWNLOADED: this file is in iCloud Drive and not downloaded to this Mac');
  const ext = path.extname(p).slice(1).toLowerCase();
  if (exts && !exts.includes(ext)) throw new Error('This file type is not supported');
  return st;
}

function defaultOutDir() {
  let videos;
  try {
    videos = app.getPath('videos');
  } catch {
    videos = os.homedir();
  }
  return path.join(videos, 'H! Clip');
}

function modelStatus() {
  return Object.fromEntries(Object.keys(models.MODELS).map((id) => {
    const m = models.spec(id);
    return [id, { kind: m.kind, size: m.size, ready: models.isReady(base(), id) }];
  }));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function startTask(kind) {
  if (task) throw new Error('Something is already running');
  task = { kind, ctrl: new AbortController() };
  return task.ctrl.signal;
}

ipcMain.handle('app:info', () => ({
  locale: app.getLocale(),
  cores: os.cpus().length,
  version: app.getVersion(),
  platform: process.platform,
  defaultOutDir: defaultOutDir(),
  shapes: Object.keys(SHAPES),
  styles: STYLE_IDS.map((id) => ({ id, ...STYLES[id] })),
  lengths: LENGTHS,
  models: modelStatus(),
  engines: { whisper: Boolean(engines.whisperPath()), llama: Boolean(engines.llamaPath()) },
  settings: store.getSettings(),
  glass: glassMode(),
}));

// Glass (blur behind panels) needs a real GPU. With software rendering
// (no GPU, remote desktop, old drivers) the renderer gets a light look
// with solid panels instead, so the app stays smooth. H_CLIP_GLASS=on|off
// forces either look.
function glassMode() {
  const force = String(process.env.H_CLIP_GLASS || '').toLowerCase();
  if (force === 'on' || force === 'off') return force;
  try {
    const g = app.getGPUFeatureStatus() || {};
    return /^enabled/.test(String(g.gpu_compositing || '')) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

ipcMain.handle('settings:set', (_e, patch) => {
  const clean = {};
  if (patch && ['ar', 'en'].includes(patch.uiLang)) clean.uiLang = patch.uiLang;
  if (patch && ['system', 'light', 'dark'].includes(patch.theme)) {
    clean.theme = patch.theme;
    nativeTheme.themeSource = patch.theme;
  }
  if (patch && typeof patch.outDir === 'string') clean.outDir = patch.outDir;
  if (patch && patch.defaults && typeof patch.defaults === 'object') clean.defaults = JSON.parse(JSON.stringify(patch.defaults));
  return store.setSettings(clean);
});

ipcMain.handle('video:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Video', extensions: VIDEO_EXT }] });
  if (r.canceled || !r.filePaths.length) return null;
  return r.filePaths[0];
});

ipcMain.handle('video:open', async (_e, p) => {
  const st = checkFile(p, VIDEO_EXT);
  const info = await probe(p);
  const id = projectId(p, st.size, st.mtimeMs);
  const saved = store.loadProject(id);
  return { id, path: p, url: pathToFileURL(p).href, name: path.basename(p), size: st.size, info, saved };
});

ipcMain.handle('projects:list', () => store.listProjects());
ipcMain.handle('projects:remove', (_e, id) => store.removeProject(String(id)));
ipcMain.handle('project:save', (_e, p) => {
  const cur = store.loadProject(String(p.id));
  if (!cur) throw new Error('Unknown project');
  const clips = Array.isArray(p.clips) ? p.clips.slice(0, 50) : cur.clips;
  const words = Array.isArray(p.words) ? p.words : cur.words;
  store.saveProject({ ...cur, clips, words, style: p.style || cur.style });
  return true;
});

ipcMain.handle('models:status', () => modelStatus());
ipcMain.handle('models:remove', (_e, id) => {
  if (!models.MODELS[id]) throw new Error('Unknown model');
  models.remove(base(), id);
  return modelStatus();
});
ipcMain.handle('models:download', async (_e, id) => {
  if (!models.MODELS[id]) throw new Error('Unknown model');
  const signal = startTask('download');
  try {
    await models.download(base(), id, { signal, onProgress: (p) => send('task:update', { stage: 'download', model: id, progress: p.total ? p.received / p.total : 0, ...p }) });
    return modelStatus();
  } finally {
    task = null;
  }
});

ipcMain.handle('analyze:start', async (_e, o) => {
  const st = checkFile(o.path, VIDEO_EXT);
  const id = projectId(o.path, st.size, st.mtimeMs);
  const language = ['auto', 'ar', 'iq', 'en'].includes(o.language) ? o.language : 'auto';
  // The task starts before the video is read, so Cancel works from the first moment.
  const signal = startTask('analyze');
  try {
    const info = await untilCancel(probe(o.path), signal);
    const saved = store.loadProject(id);
    // Same video and language: skip listening again, find moments with new settings.
    const reuse = saved && saved.words && saved.languageSetting === language && !o.fresh ? saved : null;
    const r = await analyze(
      {
        input: o.path,
        info,
        language,
        count: Number(o.count) || 6,
        length: String(o.length || 'medium'),
        smart: Boolean(o.smart),
        llmModel: o.smart ? o.llmModel : undefined,
        words: reuse ? reuse.words : undefined,
        level: reuse ? reuse.level : undefined,
        detectedLanguage: reuse ? reuse.language : undefined,
        skipRefine: Boolean(reuse && reuse.refined),
      },
      { base: base(), signal, onUpdate: (u) => send('task:update', u) },
    );
    const project = { id, path: o.path, name: path.basename(o.path), size: st.size, duration: info.duration, languageSetting: language, language: r.language, words: r.words, level: r.level, edges: EDGES, clips: r.clips, refined: true, createdAt: (saved && saved.createdAt) || Date.now() };
    store.saveProject(project);
    return { ...project, empty: Boolean(r.empty) };
  } finally {
    task = null;
  }
});

// Waits for `promise`, but stops waiting the moment Cancel is pressed.
function untilCancel(promise, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => reject(Object.assign(new Error('Cancelled'), { cancelled: true }));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener('abort', stop);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', stop);
        reject(e);
      },
    );
  });
}

ipcMain.handle('task:cancel', () => {
  if (task) task.ctrl.abort();
  return true;
});

// Moves one edge of a clip by a sentence; the new edge sits in the quiet
// next to its word (edges.js).
ipcMain.handle('clip:nudge', (_e, { id, clip, which }) => {
  const p = store.loadProject(String(id));
  if (!p) throw new Error('Unknown project');
  if (!['s-', 's+', 'e-', 'e+'].includes(which)) throw new Error('Bad edge');
  const { start, end } = nudgeClip({ start: Number(clip.start), end: Number(clip.end) }, p.words, p.level, p.duration, which);
  return { start, end };
});

ipcMain.handle('clips:more', (_e, { id, length, count, exclude }) => {
  const p = store.loadProject(String(id));
  if (!p) throw new Error('Unknown project');
  const taken = Array.isArray(exclude) ? exclude : [];
  const found = findHighlights(p.words, { ...(LENGTHS[length] || LENGTHS.medium), count: Math.min(30, (Number(count) || 3) + taken.length + 5) });
  return found
    .map((c) => fitClip(c, p.words, p.level, p.duration))
    .filter((c) => !taken.some((t) => !(c.end <= t.start || c.start >= t.end)))
    .slice(0, Number(count) || 3);
});

let previewSeq = 0;
ipcMain.handle('clip:preview', async (_e, { project, clip, shape, captions, time }) => {
  const seq = ++previewSeq;
  const p = store.loadProject(String(project));
  if (!p) throw new Error('Unknown project');
  const info = await probe(p.path);
  const out = path.join(os.tmpdir(), `h-clip-preview-${process.pid}-${seq}.jpg`);
  const plan = planClipPreview(clip, { input: p.path, info, words: p.words, shape, captions }, time, out);
  try {
    await runJob({ kind: 'preview', args: plan.args, files: plan.files, output: out, duration: 0 });
    if (seq !== previewSeq) return null;
    return `data:image/jpeg;base64,${fs.readFileSync(out).toString('base64')}`;
  } finally {
    fs.rmSync(out, { force: true });
  }
});

ipcMain.handle('out:pick', async (_e, current) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: current || defaultOutDir() });
  if (r.canceled || !r.filePaths.length) return null;
  return r.filePaths[0];
});

ipcMain.handle('export:start', async (_e, o) => {
  const p = store.loadProject(String(o.project));
  if (!p) throw new Error('Unknown project');
  checkFile(p.path);
  const outDir = o.outDir ? String(o.outDir) : store.getSettings().outDir || defaultOutDir();
  const clips = (Array.isArray(o.clips) ? o.clips : []).slice(0, 50).map((c) => ({
    id: String(c.id),
    start: Number(c.start),
    end: Number(c.end),
    title: String(c.title || '').slice(0, 120),
    framing: ['blur', 'crop', 'fit'].includes(c.framing) ? c.framing : 'blur',
    focusX: Number(c.focusX ?? 0.5),
    focusY: Number(c.focusY ?? 0.5),
  }));
  if (!clips.length) throw new Error('Pick at least one clip');
  // The task starts before the video is read, so Cancel works from the first moment.
  const signal = startTask('export');
  try {
    let info;
    try {
      info = await untilCancel(probe(p.path), signal);
    } catch (e) {
      if (e.cancelled) return { outDir, results: [], state: 'cancelled', made: 0, total: clips.length };
      throw e;
    }
    const words = Array.isArray(o.words) ? o.words : p.words;
    const jobs = planClips(clips, {
      input: p.path,
      info,
      words,
      shape: SHAPES[o.shape] ? o.shape : '9:16',
      captions: o.captions && o.captions.on !== false ? { style: String(o.captions.style || 'pulse'), position: o.captions.position, size: Number(o.captions.size) || 1, accent: o.captions.accent } : null,
      cover: o.cover !== false,
      srt: o.srt !== false,
      outDir,
      baseName: path.parse(p.path).name,
    });
    fs.mkdirSync(outDir, { recursive: true });
    allowedOpen.add(path.resolve(outDir));
    const results = await runAll(jobs, {
      signal,
      onUpdate: (u) => send('export:update', { index: u.index, total: u.total, clipId: u.job.clipId, kind: u.job.kind, progress: u.progress, status: u.status, error: u.error, output: u.job.output }),
    });
    for (const r of results) if (r.ok) allowedOpen.add(path.resolve(r.output));
    // state: done, cancelled (Cancel was pressed; made = clips saved before it) or failed.
    return { outDir, results, ...exportOutcome(jobs, results, signal.aborted) };
  } finally {
    task = null;
  }
});

ipcMain.handle('open:folder', (_e, p) => {
  const r = path.resolve(String(p));
  if (!allowedOpen.has(r)) throw new Error('Not allowed');
  return shell.openPath(r);
});
ipcMain.handle('open:item', (_e, p) => {
  const r = path.resolve(String(p));
  if (!allowedOpen.has(r)) throw new Error('Not allowed');
  shell.showItemInFolder(r);
  return true;
});

app.whenReady().then(() => {
  const tpl = menuTemplate();
  Menu.setApplicationMenu(tpl ? Menu.buildFromTemplate(tpl) : null);
  // Model downloads go through Chromium's network stack: the system's certificates
  // and proxy settings (see models.js).
  models.setFetch((url, init) => net.fetch(url, { ...init, cache: 'no-store' })); // no copy of a 3 GB model in Chromium's cache
  store = createStore(app.getPath('userData'));
  createWindow();
});
app.on('window-all-closed', () => {
  if (task) task.ctrl.abort();
  app.quit();
});
