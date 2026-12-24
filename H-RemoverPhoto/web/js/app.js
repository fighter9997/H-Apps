import { t, setLang, getLang, detect, LANGS, RTL } from './i18n.js';
import { Photo, FRAMES, layout, paint, canvas, free, decode, readBox, writeBox, MAX_PIXELS } from './photo.js';
import { eraseBox, resample } from './imaging.js';
import { zip } from './zip.js';

const $ = (id) => document.getElementById(id);
const all = (q, el = document) => [...el.querySelectorAll(q)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const root = new URL(document.body.dataset.root, location.href).href;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const COLOURS = ['#FFFFFF', '#000000', '#E8E2D6', '#D6A44A', '#C62F2F', '#2F6DB5', '#A9CCE8', '#3B8F5A', '#F2B8C6'];
const GRADIENTS = [['#F7F6F2', '#B7B1A6'], ['#F3D9A4', '#D6A44A'], ['#BFE3F2', '#4E8FC0'], ['#F6C6B5', '#D9617B'], ['#CDE8C9', '#3B8F5A']];

const look = { bg: { kind: 'none' }, blur: 5, shadow: 'none', frame: 'original', margin: 8, image: null };
const app = {
  photos: [], now: null, tab: 'bg', brush: 'erase', brushSize: 34, eraseSize: 44,
  zoom: { s: 1, x: 0, y: 0 }, comparing: false, wipe: null, hole: null, busy: null, screen: 'home',
};
const save = { format: 'png', res: 'full', webp: false };

// ---- worker -------------------------------------------------------------
let worker;
const waiting = new Map();
let ticket = 0;
function ask(op, data, transfer = [], progress = () => {}) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: oneCore ? 'one core' : '' });
    worker.onmessage = ({ data: m }) => {
      const w = waiting.get(m.id);
      if (!w) return;
      if (m.progress) return w.progress(m.progress);
      waiting.delete(m.id);
      note();
      if (m.error) w.no(Object.assign(new Error(m.error), { detail: m.text }));
      else w.ok(m.result);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      // The worker is gone (usually memory): the next job starts a fresh one.
      worker.terminate();
      worker = null;
      for (const w of waiting.values()) w.no(new Error('memory'));
      waiting.clear();
      note();
    };
  }
  const id = ++ticket;
  const done = new Promise((ok, no) => waiting.set(id, { ok, no, progress, op }));
  note();
  worker.postMessage({ id, op, ...data }, transfer);
  done.id = id;
  return done;
}

// ---- pages that close by themselves -------------------------------------
// A phone that runs out of memory reloads the page without a word. A note left
// while the AI works shows that this happened; if it was cutting a photo, the
// light version is used from then on. Test versions of Safari from late 2026
// can also close the page when the AI uses several cores at once (WebKit bug
// 336143), so after any such ending Safari stays on one core.
const notes = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage off */ } } };
const note = () => { const ops = [...waiting.values()].map((w) => w.op); notes.set('working', ops.includes('cut') ? 'cut' : ops[0]); };
const died = notes.get('working');
notes.set('working', null);
if (died && navigator.vendor.startsWith('Apple')) notes.set('one core', '1');
const oneCore = !!notes.get('one core');
if (died === 'cut') notes.set('light', '1');
let light = !!notes.get('light') || (navigator.deviceMemory || 8) < 4;
addEventListener('pagehide', () => notes.set('working', null));
const goLight = () => { light = true; notes.set('light', '1'); };
async function cutJob(p, start) {
  const px = p.pixels();
  try { return await start({ rgba: px.data.buffer, w: p.w, h: p.h, light }, [px.data.buffer]); }
  catch (e) {
    if (e.message !== 'memory' || light) throw e;
    goLight();
    const again = p.pixels();
    return await start({ rgba: again.data.buffer, w: p.w, h: p.h, light }, [again.data.buffer]);
  }
}

// ---- words --------------------------------------------------------------
function words() {
  const l = getLang();
  document.documentElement.lang = l;
  document.documentElement.dir = RTL.has(l) ? 'rtl' : 'ltr';
  document.title = t('metaTitle');
  for (const e of all('[data-i18n]')) e.textContent = t(e.dataset.i18n);
  for (const e of all('[data-i18n-label]')) { e.setAttribute('aria-label', t(e.dataset.i18nLabel)); if (e.tagName === 'BUTTON') e.title = t(e.dataset.i18nLabel); }
  for (const e of all('[data-i18n-alt]')) e.alt = t(e.dataset.i18nAlt);
  $('lang').value = l;
  drawFrames(); drawEnhanceSizes(); cardsText(); drawSaveText(); askAgain();
}
const mb = (n) => (n / 1e6).toLocaleString(getLang() === 'ar' ? 'ar-IQ-u-nu-latn' : getLang(), { maximumFractionDigits: 0 });
const span = (s) => (s < 90 ? t('sec', { n: Math.max(1, Math.round(s)) }) : t('min', { n: Math.round(s / 60) }));

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, Math.max(3200, text.length * 70));
}

// ---- status card --------------------------------------------------------
let lastStatus = null;
function status(p, op) {
  lastStatus = p ? [p, op] : null;
  $('status').hidden = !p;
  if (!p) return;
  const meter = $('meter');
  let text = '', part = null;
  if (p.stage === 'download') {
    if (p.fromDisk) { text = t('stOpen'); } else {
      text = t(p.waiting ? 'stWaiting' : 'stDownload', { done: mb(p.done), total: mb(p.total) });
      part = p.done / p.total;
    }
  } else if (p.stage === 'open') text = t('stOpen');
  else if (p.stage === 'work' && op === 'enhance') {
    text = t('stEnhance', { pct: Math.floor(p.part * 100) });
    part = p.part;
    if (p.left) text += ` · ${t('stLeft', { time: span(p.left) })}`;
  } else if (p.stage === 'work') text = t(op === 'erase' ? 'stErase' : 'stCut');
  else if (p.stage === 'error') text = t(p.key);
  if ($('statusText').textContent !== text) $('statusText').textContent = text;
  meter.hidden = p.stage === 'error';
  meter.classList.toggle('busy', part === null);
  meter.style.setProperty('--part', part ?? 1);
  $('btnStop').hidden = !(op === 'enhance' && p.stage === 'work');
  $('btnRetry').hidden = p.stage !== 'error';
}
const askAgain = () => { if (lastStatus) status(...lastStatus); };

/** Run one AI job on the photo being edited, with its progress and its errors. */
async function job(op, data, transfer, photo) {
  let began = 0;
  const show = (p) => {
    if (op === 'enhance' && p.stage === 'work') {
      if (!p.part) began = performance.now();
      else p.left = ((performance.now() - began) / 1000 / p.part) * (1 - p.part);
    }
    app.busy.last = p;
    if (app.now === photo) status(p, op);
  };
  const run = ask(op, data, transfer, show);
  app.busy = { op, id: run.id, photo };
  controls();
  show({ stage: 'open' });
  try {
    const r = await run;
    if (app.now === photo) status(null);
    return r;
  } finally { app.busy = null; controls(); }
}
let again = null;
function fail(e, retry) {
  console.error('[H! RemoverPhoto]', e.message, e.detail || '');
  const key = { download: 'errDownload', memory: 'errMemory' }[e.message] || 'errOther';
  again = retry;
  status({ stage: 'error', key });
}
$('btnRetry').onclick = () => { const f = again; again = null; status(null); f?.(); };
$('btnStop').onclick = () => { if (app.busy) worker.postMessage({ op: 'stop', id: app.busy.id }); };

// ---- opening photos -----------------------------------------------------
let wanted = 'bg';
function choose(tab) { wanted = tab; $('file').value = ''; $('file').click(); }
$('pick').onclick = () => choose('bg');
$('pickErase').onclick = () => choose('erase');
$('pickEnhance').onclick = () => choose('enhance');
$('btnMore').onclick = () => choose('bg');
$('btnHome').onclick = () => goHome();
$('btnAll').onclick = () => openBatch();
$('brand').onclick = (e) => { if (app.screen !== 'home') { e.preventDefault(); goHome(); } };
$('file').onchange = () => addFiles([...$('file').files], wanted);

for (const b of all('[data-sample]')) b.onclick = async () => {
  const name = b.dataset.sample;
  try {
    const r = await fetch(`${root}samples/${name}.jpg`);
    if (!r.ok) throw new Error('download');
    addFiles([new File([await r.blob()], `${name}.jpg`, { type: 'image/jpeg' })], 'bg');
  } catch { toast(t('errDownload')); }
};

async function addFiles(files, tab = 'bg') {
  files = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif|avif|jxl)$/i.test(f.name));
  if (!files.length) return;
  const more = app.screen === 'batch' || app.photos.length > 1;
  if (files.length === 1 && !more) {
    clearPhotos();
    const p = new Photo(files[0]);
    app.photos = [p];
    await openPhoto(p, tab);
    return;
  }
  for (const f of files) app.photos.push(new Photo(f));
  await openBatch();
}
function clearPhotos() {
  for (const p of app.photos) { p.gone = true; p.file = null; p.stored = null; for (const k of ['src', 'srcSmall', 'cut', 'cutSmall', 'thumb']) free(p[k]); }
  app.photos = [];
  app.now = null;
}

function show(screen) {
  app.screen = screen;
  $('home').hidden = screen !== 'home';
  $('batch').hidden = screen !== 'batch';
  $('edit').hidden = screen !== 'edit';
  $('barEdit').hidden = screen === 'home';
  $('btnAll').hidden = !(screen === 'edit' && app.photos.length > 1);
  $('btnHome').hidden = screen === 'edit' && app.photos.length > 1;
  document.body.classList.toggle('editing', screen === 'edit');
  document.body.classList.toggle('inside', screen !== 'home');
  controls();
  scrollTo(0, 0);
}
async function goHome() {
  if (app.busy) { worker?.terminate(); worker = null; waiting.clear(); note(); app.busy = null; }
  status(null);
  clearPhotos();
  app.hole = null;
  show('home');
}

async function openPhoto(p, tab = app.tab) {
  status(null);
  app.now = p;
  app.hole = null;
  app.zoom = { s: 1, x: 0, y: 0 };
  app.wipe = null;
  show('edit');
  try { await p.open(); } catch (e) {
    if (app.now !== p) return;
    toast(t('errFile', { name: p.file?.name || '' }));
    if (app.photos.length > 1) { p.state = 'bad'; openBatch(); } else goHome();
    return;
  }
  if (p.shrunk && !p.told) { p.told = true; toast(t('shrunk', { w: p.w, h: p.h })); }
  setTab(tab);
  draw();
}

/** Make sure the photo has its cut-out; tabs that need it call this. */
async function needCut(p = app.now) {
  if (!p || p.alpha || app.busy) return;
  try {
    const r = await cutJob(p, (data, move) => job('cut', data, move, p));
    if (p.gone) return;
    p.setAlpha(new Uint8ClampedArray(r.alpha));
    p.state = 'done';
    if (app.now === p) {
      if (!r.found) { toast(t('notFound')); app.brush = 'keep'; setTab('edges'); } else reveal();
      controls(); drawFrames(); draw();
    }
  } catch (e) { if (app.now === p) fail(e, () => needCut(p)); }
}

// ---- drawing the stage --------------------------------------------------
const view = $('view'), stage = $('stage');
const vx = view.getContext('2d');
const isPhotoView = () => app.tab === 'erase' || app.tab === 'enhance' || !app.now?.alpha;
const shape = (p) => (isPhotoView() || app.tab === 'edges' ? { W: p.w, H: p.h, x: 0, y: 0 } : layout(p, look));

/** Screen position of the picture: scale and top-left corner, in CSS pixels. */
function place(p = app.now) {
  const L = shape(p), w = stage.clientWidth, h = stage.clientHeight;
  const top = 18, bottom = 74, side = 18;
  const fit = Math.min((w - side * 2) / L.W, (h - top - bottom) / L.H);
  const k = fit * app.zoom.s;
  return { L, k, fit, x: w / 2 - (L.W * k) / 2 + app.zoom.x, y: top + (h - top - bottom) / 2 - (L.H * k) / 2 + app.zoom.y };
}
let queued = false;
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; render(); }); } }

const checker = (() => {
  const c = canvas(24, 24);
  c.x.fillStyle = '#1A1D24'; c.x.fillRect(0, 0, 24, 24);
  c.x.fillStyle = '#252932'; c.x.fillRect(0, 0, 12, 12); c.x.fillRect(12, 12, 12, 12);
  return vx.createPattern(c, 'repeat');
})();

function render() {
  const p = app.now;
  if (app.screen !== 'edit' || !p?.src) return;
  const r = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(stage.clientWidth * r), ch = Math.round(stage.clientHeight * r);
  if (view.width !== cw || view.height !== ch) { view.width = cw; view.height = ch; }
  vx.setTransform(1, 0, 0, 1, 0, 0);
  vx.clearRect(0, 0, cw, ch);
  vx.imageSmoothingQuality = 'high';
  const P = place(p), k = P.k * r;
  vx.translate(Math.round(P.x * r), Math.round(P.y * r));
  const W = P.L.W * k, H = P.L.H * k;
  const src = k <= (p.srcSmall.width / p.w) * 1.02 ? p.srcSmall : p.src;
  vx.save();
  vx.beginPath(); vx.rect(0, 0, W, H); vx.clip();
  const original = () => vx.drawImage(src, P.L.x * k, P.L.y * k, p.w * k, p.h * k);
  const result = () => {
    vx.fillStyle = checker;
    vx.fillRect(0, 0, W, H);
    if (app.tab === 'edges') {
      // The removed part stays faintly visible, to know what can come back.
      vx.globalAlpha = 0.22; original(); vx.globalAlpha = 1;
      const c = k <= (p.cutSmall.width / p.w) * 1.02 ? p.cutSmall : p.cut;
      vx.drawImage(c, 0, 0, p.w * k, p.h * k);
    } else paint(vx, p, look, k);
  };
  if (app.comparing) {
    if (isPhotoView() && p.first) vx.drawImage(p.first, 0, 0, W, H); else original();
  } else if (isPhotoView()) original();
  else if (app.wipe !== null) {
    result();
    const lean = Math.tan((12 * Math.PI) / 180) * H, at = -lean / 2 + (W + lean) * (1 - app.wipe);
    vx.save();
    vx.beginPath(); vx.moveTo(-lean, 0); vx.lineTo(at + lean / 2, 0); vx.lineTo(at - lean / 2, H); vx.lineTo(-lean, H); vx.clip();
    original();
    vx.restore();
    vx.strokeStyle = '#D6A44A'; vx.lineWidth = 4 * r;
    vx.beginPath(); vx.moveTo(at + lean / 2, 0); vx.lineTo(at - lean / 2, H); vx.stroke();
  } else result();
  if (app.hole && app.tab === 'erase' && !app.comparing) { vx.globalAlpha = 0.62; vx.drawImage(app.hole.c, 0, 0, W, H); vx.globalAlpha = 1; }
  vx.restore();
  if (app.pointer && (app.tab === 'edges' || app.tab === 'erase') && !app.busy) {
    const d = brushRadius() * r;
    vx.setTransform(1, 0, 0, 1, 0, 0);
    vx.beginPath(); vx.arc(app.pointer.x * r, app.pointer.y * r, d, 0, 7);
    vx.lineWidth = 3 * r; vx.strokeStyle = 'rgba(11,12,16,.7)'; vx.stroke();
    vx.lineWidth = 1.5 * r; vx.strokeStyle = '#F7F6F2'; vx.stroke();
  }
}
function reveal() {
  if (calm.matches) { app.wipe = null; return draw(); }
  const start = performance.now();
  app.wipe = 0;
  const step = (now) => {
    if (app.wipe === null) return;
    const q = clamp((now - start) / 850, 0, 1);
    app.wipe = q < 0.5 ? 4 * q ** 3 : 1 - (-2 * q + 2) ** 3 / 2;
    if (q >= 1) app.wipe = null;
    render();
    if (q < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
new ResizeObserver(draw).observe(stage);

// ---- pointers: paint, move, zoom ----------------------------------------
const fingers = new Map();
let act = null;
const brushRadius = () => (app.tab === 'erase' ? app.eraseSize : app.brushSize) / 2;
const spot = (e) => { const b = view.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
/** Screen point to photo pixels. */
function toPhoto(s) { const P = place(); return { x: (s.x - P.x) / P.k - P.L.x, y: (s.y - P.y) / P.k - P.L.y, k: P.k }; }

view.addEventListener('pointerdown', (e) => {
  if (!app.now?.src) return;
  view.setPointerCapture(e.pointerId);
  const s = spot(e);
  fingers.set(e.pointerId, s);
  if (fingers.size === 2) {
    if (act?.kind === 'brush') undoStroke();
    if (act?.kind === 'hole') { app.hole = act.before; }
    act = { kind: 'pinch', from: [...fingers.values()].map((f) => ({ ...f })), zoom: { ...app.zoom } };
    return draw();
  }
  if (fingers.size > 1) return;
  if (e.button === 1 || e.button === 2 || app.space) act = { kind: 'pan', s, zoom: { ...app.zoom } };
  else if (app.busy) act = { kind: 'pan', s, zoom: { ...app.zoom } };
  else if (app.tab === 'edges' && app.now.alpha) startStroke(s);
  else if (app.tab === 'erase') startHole(s);
  else if (app.now.alpha && !isPhotoView()) act = { kind: 'move', s, offset: { ...app.now.offset } };
  else act = { kind: 'pan', s, zoom: { ...app.zoom } };
});
view.addEventListener('pointermove', (e) => {
  const s = spot(e);
  if (e.pointerType === 'mouse' || fingers.has(e.pointerId)) app.pointer = s;
  if (!fingers.has(e.pointerId)) return draw();
  fingers.set(e.pointerId, s);
  if (!act) return;
  if (act.kind === 'pinch' && fingers.size >= 2) {
    const [a, b] = act.from, [c, d] = [...fingers.values()];
    const was = Math.hypot(a.x - b.x, a.y - b.y) || 1, is = Math.hypot(c.x - d.x, c.y - d.y);
    app.zoom = { ...act.zoom };
    zoomAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, is / was);
    app.zoom.x += (c.x + d.x) / 2 - (a.x + b.x) / 2;
    app.zoom.y += (c.y + d.y) / 2 - (a.y + b.y) / 2;
  } else if (act.kind === 'pan') {
    app.zoom.x = act.zoom.x + s.x - act.s.x; app.zoom.y = act.zoom.y + s.y - act.s.y;
  } else if (act.kind === 'move') {
    const k = place().k;
    app.now.offset = { x: act.offset.x + (s.x - act.s.x) / k, y: act.offset.y + (s.y - act.s.y) / k };
  } else {
    // Every point the finger passed, not only the last one: smoother strokes.
    const list = e.getCoalescedEvents?.().map(spot) || [];
    for (const q of list.length ? list : [s]) (act.kind === 'brush' ? stroke : holeTo)(q);
  }
  draw();
});
function lift(e) {
  if (!fingers.delete(e.pointerId)) return;
  if (e.pointerType !== 'mouse') app.pointer = null;
  if (act?.kind === 'brush') endStroke();
  if (act?.kind === 'hole') controls();
  if (fingers.size === 0) act = null;
  draw();
}
view.addEventListener('pointerup', lift);
view.addEventListener('pointercancel', lift);
view.addEventListener('pointerleave', () => { app.pointer = null; draw(); });
view.addEventListener('contextmenu', (e) => e.preventDefault());
view.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(spot(e), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
  draw();
}, { passive: false });
function zoomAt(s, f) {
  const P = place(), z = app.zoom, next = clamp(z.s * f, 0.5, 16);
  f = next / z.s;
  const nx = s.x - (s.x - P.x) * f, ny = s.y - (s.y - P.y) * f;
  z.s = next;
  const Q = place();
  z.x += nx - Q.x; z.y += ny - Q.y;
}
$('btnFit').onclick = () => { app.zoom = { s: 1, x: 0, y: 0 }; draw(); };

// ---- touch up: erase and bring back -------------------------------------
function startStroke(s) {
  const p = app.now;
  act = { kind: 'brush', last: toPhoto(s), before: p.alpha.slice(), area: null, keep: app.brush === 'keep' };
  dab(act.last);
}
function stroke(s) {
  const q = toPhoto(s), a = act.last, r = brushRadius() / q.k;
  const n = Math.max(1, Math.ceil(Math.hypot(q.x - a.x, q.y - a.y) / Math.max(1, r * 0.25)));
  for (let i = 1; i <= n; i++) dab({ x: a.x + ((q.x - a.x) * i) / n, y: a.y + ((q.y - a.y) * i) / n, k: q.k }, i < n);
  act.last = q;
}
let dirty = null;
const join = (a, b) => {
  if (!a) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
function dab(q) {
  const p = app.now, r = Math.max(0.6, brushRadius() / q.k);
  // Bringing back reaches a little wider than removing, so going over the same
  // line restores it completely.
  const [hard, end] = act.keep ? [0.9, 1] : [0.66, 0.9];
  const x0 = Math.max(0, Math.floor(q.x - r)), y0 = Math.max(0, Math.floor(q.y - r));
  const x1 = Math.min(p.w, Math.ceil(q.x + r) + 1), y1 = Math.min(p.h, Math.ceil(q.y + r) + 1);
  if (x1 <= x0 || y1 <= y0) return;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const d = Math.hypot(x + 0.5 - q.x, y + 0.5 - q.y) / r;
    if (d >= end) continue;
    const f = d < hard ? 1 : (end - d) / (end - hard), i = y * p.w + x;
    p.alpha[i] = act.keep ? Math.max(p.alpha[i], 255 * f) : Math.min(p.alpha[i], 255 * (1 - f));
  }
  const b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  act.area = join(act.area, b);
  if (!dirty) requestAnimationFrame(flush);
  dirty = join(dirty, b);
}
function flush() { if (dirty && app.now?.alpha) app.now.patchCut(dirty); dirty = null; render(); }
function undoStroke() {
  if (act.area) { app.now.alpha.set(act.before); app.now.patchCut(act.area); }
}
function endStroke() {
  const p = app.now, b = act.area;
  if (!b) return;
  if (dirty) flush();
  const before = readBox(act.before, p.w, b), after = readBox(p.alpha, p.w, b);
  p.remember({
    bytes: before.length * 2,
    go(back) { writeBox(p.alpha, p.w, b, back ? before : after); p.patchCut(b); p.shape(); },
  });
  p.shape(); p.blurred = null; p.touched = true;
  controls();
}

// ---- object eraser ------------------------------------------------------
function startHole(s) {
  const p = app.now;
  const before = app.hole;
  const k = Math.min(1, 1200 / Math.max(p.w, p.h));
  const c = canvas(p.w * k, p.h * k, true);
  if (before) c.x.drawImage(before.c, 0, 0);
  c.x.lineCap = c.x.lineJoin = 'round';
  c.x.strokeStyle = c.x.fillStyle = '#D6A44A';
  app.hole = { c, k };
  act = { kind: 'hole', before, last: toPhoto(s) };
  const r = (brushRadius() / act.last.k) * k;
  c.x.beginPath(); c.x.arc(act.last.x * k, act.last.y * k, r, 0, 7); c.x.fill();
}
function holeTo(s) {
  const { c, k } = app.hole, q = toPhoto(s);
  c.x.lineWidth = (brushRadius() / q.k) * k * 2;
  c.x.beginPath(); c.x.moveTo(act.last.x * k, act.last.y * k); c.x.lineTo(q.x * k, q.y * k); c.x.stroke();
  act.last = q;
}
$('btnEraseClear').onclick = () => { app.hole = null; controls(); draw(); };
$('btnErase').onclick = () => runErase();
async function runErase() {
  const p = app.now, hole = app.hole;
  if (!p || !hole || app.busy) return;
  const { c, k } = hole, d = c.x.getImageData(0, 0, c.width, c.height).data;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0, i = 3; y < c.height; y++) for (let x = 0; x < c.width; x++, i += 4) if (d[i] > 100) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) { app.hole = null; controls(); return draw(); }
  const b = eraseBox({ x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k }, p.w, p.h);
  const m = canvas(b.w, b.h, true);
  m.x.drawImage(c, b.x * k, b.y * k, b.w * k, b.h * k, 0, 0, b.w, b.h);
  const md = m.x.getImageData(0, 0, b.w, b.h).data, mask = new Uint8ClampedArray(b.w * b.h);
  for (let i = 0; i < mask.length; i++) mask[i] = md[i * 4 + 3] > 100 ? 255 : 0;
  free(m);
  const was = p.pixels(b);
  try {
    const r = await job('erase', { rgba: was.data.slice().buffer, mask: mask.slice().buffer, w: b.w, h: b.h }, [], p);
    if (p.gone) return;
    keepFirst(p);
    const now = new ImageData(new Uint8ClampedArray(r.rgba), b.w, b.h);
    const alpha = p.alpha ? fillAlpha(p, b, mask) : null;
    const oldAlpha = p.alpha ? readBox(p.alpha, p.w, b) : null;
    const put = (px, a) => {
      p.src.x.putImageData(px, b.x, b.y);
      p.refreshSrc();
      if (a) { const full = p.alpha; writeBox(full, p.w, b, a); p.setAlpha(full); }
    };
    put(now, alpha);
    p.edited = true;
    p.remember({ bytes: was.data.length * 2, go: (back) => (back ? put(was, oldAlpha) : put(now, alpha)) });
    if (app.now === p) app.hole = null;
  } catch (e) { if (app.now === p) fail(e, runErase); }
  controls(); draw();
}
/** After erasing: is the hole now part of the subject or of the background?
 *  What surrounds it decides. */
function fillAlpha(p, b, mask) {
  const a = readBox(p.alpha, p.w, b);
  const n = 160, s = resample(mask, b.w, b.h, 1, n, n), q = resample(a, b.w, b.h, 1, n, n);
  let on = 0, off = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (s[y * n + x] > 20) continue;
    let near = false;
    for (let j = -3; j <= 3 && !near; j++) for (let i = -3; i <= 3; i++) if (s[clamp(y + j, 0, n - 1) * n + clamp(x + i, 0, n - 1)] > 100) { near = true; break; }
    if (near) { if (q[y * n + x] > 127) on++; else off++; }
  }
  const v = on > off ? 255 : 0;
  for (let i = 0; i < a.length; i++) if (mask[i]) a[i] = v;
  return a;
}
/** The photo as it came, small, for comparing after erasing or sharpening. */
function keepFirst(p) {
  if (p.first) return;
  p.first = canvas(p.srcSmall.width, p.srcSmall.height);
  p.first.x.drawImage(p.srcSmall, 0, 0);
}

// ---- sharpen ------------------------------------------------------------
const targets = (p) => [1, 2, 4].filter((n) => n === 1 || p.w * p.h * n * n <= MAX_PIXELS);
let target = 2;
function drawEnhanceSizes() {
  const p = app.now;
  const box = $('enhanceSize');
  box.replaceChildren();
  if (!p?.w) return;
  const list = targets(p);
  if (!list.includes(target)) target = list[list.length - 1];
  for (const n of list) {
    const b = document.createElement('button');
    b.innerHTML = '<span></span><small dir="ltr"></small>';
    b.firstChild.textContent = n === 1 ? t('same') : `×${n}`;
    if (n > 1) b.firstChild.dir = 'ltr';
    b.lastChild.textContent = `${p.w * n}×${p.h * n}`;
    b.className = n === target ? 'on' : '';
    b.onclick = () => { target = n; drawEnhanceSizes(); };
    box.append(b);
  }
}
$('btnEnhance').onclick = () => runEnhance();
async function runEnhance() {
  const p = app.now;
  if (!p || app.busy) return;
  const outW = p.w * target, outH = p.h * target;
  // The model draws four times bigger, so a large photo is worked on from a smaller copy.
  const k = Math.min(1, Math.sqrt(0.75e6 / (p.w * p.h)));
  const w = Math.max(8, Math.round(p.w * k)), h = Math.max(8, Math.round(p.h * k));
  const c = canvas(w, h, true);
  c.x.drawImage(p.src, 0, 0, w, h);
  const px = c.x.getImageData(0, 0, w, h);
  free(c);
  try {
    const r = await job('enhance', { rgba: px.data.buffer, w, h, outW, outH }, [px.data.buffer], p);
    if (r.stopped || p.gone) return draw();
    keepFirst(p);
    const old = { src: p.src, alpha: p.alpha, w: p.w, h: p.h };
    const next = canvas(outW, outH, true);
    next.x.putImageData(new ImageData(new Uint8ClampedArray(r.rgba), outW, outH), 0, 0);
    const alpha = p.alpha ? Uint8ClampedArray.from(resample(p.alpha, p.w, p.h, 1, outW, outH)) : null;
    const now = { src: next, alpha, w: outW, h: outH };
    const put = (v) => {
      const f = v.w / p.w;
      p.offset = { x: p.offset.x * f, y: p.offset.y * f };
      p.src = v.src; p.w = v.w; p.h = v.h;
      p.refreshSrc();
      p.alpha = null;
      if (v.alpha) p.setAlpha(v.alpha); else { free(p.cut); p.cut = null; }
      drawEnhanceSizes();
    };
    put(now);
    p.edited = true;
    p.remember({ bytes: (old.w * old.h + outW * outH) * 4, go: (back) => put(back ? old : now) });
    app.wipe = null;
  } catch (e) { if (app.now === p) fail(e, runEnhance); }
  controls(); draw();
}

// ---- tabs and controls --------------------------------------------------
function setTab(tab) {
  app.tab = tab;
  for (const b of all('#tabs button')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const s of all('.panel')) s.hidden = s.dataset.panel !== tab;
  view.style.cursor = tab === 'edges' || tab === 'erase' ? 'none' : 'grab';
  if (tab === 'enhance') drawEnhanceSizes();
  controls(); draw();
  if (tab !== 'erase' && tab !== 'enhance') needCut();
}
for (const b of all('#tabs button')) b.onclick = () => { if (!app.busy || app.busy.op === 'cut') { app.zoom = { s: 1, x: 0, y: 0 }; setTab(b.dataset.tab); } };
$('tabs').addEventListener('keydown', (e) => {
  const list = all('#tabs button'), i = list.indexOf(document.activeElement);
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (i < 0 || !step) return;
  const n = list[(i + step * (document.documentElement.dir === 'rtl' ? -1 : 1) + list.length) % list.length];
  n.focus(); n.click();
});

const press = (box, f) => { for (const b of all('button', box)) b.classList.toggle('on', f(b)); for (const b of all('button', box)) b.setAttribute('aria-pressed', b.classList.contains('on')); };
function controls() {
  const p = app.now, busy = !!app.busy;
  $('btnUndo').disabled = busy || !p?.past.length;
  $('btnRedo').disabled = busy || !p?.future.length;
  $('btnErase').disabled = busy || !app.hole;
  $('btnEraseClear').disabled = busy || !app.hole;
  $('btnEnhance').disabled = busy;
  const ready = app.screen === 'edit' ? p?.src && (isPhotoView() ? app.tab === 'erase' || app.tab === 'enhance' : true) && !busy
    : app.screen === 'batch' && app.photos.some((x) => x.state === 'done');
  $('btnDownload').hidden = app.screen === 'home';
  $('btnDownload').disabled = !ready;
  press($('bgKinds'), (b) => b.dataset.bg === look.bg.kind);
  press($('colours'), (b) => look.bg.kind === 'colour' && b.dataset.value === look.bg.value);
  press($('gradients'), (b) => look.bg.kind === 'gradient' && b.dataset.value === look.bg.value.join());
  press($('shadows'), (b) => b.dataset.shadow === look.shadow);
  press($('brushMode'), (b) => b.dataset.brush === app.brush);
  press($('frames'), (b) => b.dataset.frame === look.frame);
  $('blurRow').hidden = look.bg.kind !== 'blur';
  $('marginRow').hidden = look.frame === 'original';
}
const changed = () => { controls(); draw(); };
for (const b of all('#bgKinds button')) b.onclick = () => {
  if (b.dataset.bg === 'image') { $('fileBg').value = ''; $('fileBg').click(); return; }
  look.bg = { kind: b.dataset.bg }; changed();
};
$('fileBg').onchange = async () => {
  const f = $('fileBg').files[0];
  if (!f) return;
  try {
    const b = await decode(f), w = b.width || b.naturalWidth, h = b.height || b.naturalHeight, k = Math.min(1, 3000 / Math.max(w, h));
    const c = canvas(w * k, h * k);
    c.x.drawImage(b, 0, 0, c.width, c.height);
    free(look.image);
    look.image = c;
    look.bg = { kind: 'image' };
    changed();
  } catch { toast(t('errFile', { name: f.name })); }
};
const dot = (value, background) => { const b = document.createElement('button'); b.className = 'dot'; b.dataset.value = value; b.style.background = background; b.setAttribute('aria-label', String(value).replace(',', ' ')); return b; };
for (const c of COLOURS) { const b = dot(c, c); b.onclick = () => { look.bg = { kind: 'colour', value: c }; changed(); }; $('colours').append(b); }
{
  const any = document.createElement('label');
  any.className = 'dot any';
  any.innerHTML = '<span class="sr" data-i18n="bgCustom"></span><input type="color" value="#2F6DB5">';
  any.lastChild.oninput = (e) => { look.bg = { kind: 'colour', value: e.target.value }; changed(); };
  $('colours').append(any);
}
for (const g of GRADIENTS) { const b = dot(g.join(), `linear-gradient(192deg, ${g})`); b.onclick = () => { look.bg = { kind: 'gradient', value: g }; changed(); }; $('gradients').append(b); }
for (const b of all('#shadows button')) b.onclick = () => { look.shadow = b.dataset.shadow; changed(); };
for (const b of all('#brushMode button')) b.onclick = () => { app.brush = b.dataset.brush; changed(); };
$('blurAmount').oninput = (e) => { look.blur = +e.target.value; draw(); };
const showSize = (e, key) => { app[key] = +e.target.value; app.pointer = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }; draw(); };
$('brushSize').oninput = (e) => showSize(e, 'brushSize');
$('eraseSize').oninput = (e) => showSize(e, 'eraseSize');
for (const id of ['brushSize', 'eraseSize']) $(id).onchange = () => { app.pointer = null; draw(); };
$('margin').oninput = (e) => { look.margin = +e.target.value; draw(); };
$('btnCentre').onclick = () => { if (app.now) { app.now.offset = { x: 0, y: 0 }; draw(); } };

function drawFrames() {
  $('frames').replaceChildren(...FRAMES.map((f) => {
    const b = document.createElement('button');
    const a = f.a || (f.id === 'original' && app.now?.w ? app.now.w / app.now.h : 1.25), h = Math.min(32, 34 / a), w = h * a;
    b.className = 'frame'; b.dataset.frame = f.id;
    b.innerHTML = '<i></i><span></span><small dir="ltr"></small>';
    b.children[0].style.cssText = `--w:${w.toFixed(1)}px;--h:${h.toFixed(1)}px`;
    b.children[1].textContent = t(f.name);
    b.children[2].textContent = f.note || '';
    b.onclick = () => { look.frame = f.id; if (app.now) app.now.offset = { x: 0, y: 0 }; app.zoom = { s: 1, x: 0, y: 0 }; changed(); };
    return b;
  }));
  controls();
}

function travel(back) {
  if (app.busy || !app.now) return;
  if (app.now.travel(back)) { app.hole = null; controls(); draw(); }
}
$('btnUndo').onclick = () => travel(true);
$('btnRedo').onclick = () => travel(false);
const compare = (on) => { if (app.comparing !== on) { app.comparing = on; draw(); } };
$('btnCompare').addEventListener('pointerdown', (e) => { e.preventDefault(); $('btnCompare').setPointerCapture(e.pointerId); compare(true); });
for (const n of ['pointerup', 'pointercancel', 'blur']) $('btnCompare').addEventListener(n, () => compare(false));
$('btnCompare').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); compare(true); } });
$('btnCompare').addEventListener('keyup', () => compare(false));
$('btnCompare').addEventListener('contextmenu', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  if (app.screen !== 'edit' || document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z') { e.preventDefault(); travel(!e.shiftKey); }
  else if (mod && k === 'y') { e.preventDefault(); travel(false); }
  else if (mod && k === 's') { e.preventDefault(); if (!$('btnDownload').disabled) openSave(); }
  else if (k === ' ' && document.activeElement === view) { e.preventDefault(); app.space = true; }
  else if (e.key === '[' || e.key === ']') {
    const s = $(app.tab === 'erase' ? 'eraseSize' : 'brushSize');
    s.value = +s.value + (e.key === ']' ? 6 : -6);
    app[app.tab === 'erase' ? 'eraseSize' : 'brushSize'] = +s.value;
    draw();
  }
});
addEventListener('keyup', (e) => { if (e.key === ' ') app.space = false; });

// ---- many photos --------------------------------------------------------
let running = false;
async function openBatch() {
  const p = app.now;
  app.now = null;
  if (p?.src) { makeThumb(p); await p.rest(); }
  show('batch');
  drawCards();
  runBatch();
}
async function runBatch() {
  if (running) return;
  running = true;
  try {
    for (let p; (p = app.photos.find((x) => x.state === 'new' && x !== app.now)) && app.photos.length > 1;) {
      if (app.busy) { await new Promise((r) => setTimeout(r, 200)); continue; }
      p.state = 'work'; card(p);
      try {
        await p.open();
        if (!p.thumb) { makeThumb(p); card(p); }
        app.busy = { op: 'cut', photo: p };
        const r = await cutJob(p, (data, move) => ask('cut', data, move, (s) => { p.progress = s; cardsText(); })).finally(() => { app.busy = null; });
        if (p.gone) continue;
        p.setAlpha(new Uint8ClampedArray(r.alpha));
        p.state = 'done';
        makeThumb(p);
      } catch (e) {
        console.error('[H! RemoverPhoto]', e.message, e.detail || '');
        p.state = 'bad';
        p.why = e.message === 'download' ? 'errDownload' : e.message === 'memory' ? 'errMemory' : null;
      }
      if (p !== app.now) await p.rest();
      card(p); cardsText(); controls();
    }
  } finally { running = false; }
}
function makeThumb(p) {
  if (!p.src) return;
  const L = p.alpha ? layout(p, look) : { W: p.w, H: p.h }, k = Math.min(1, 360 / Math.max(L.W, L.H));
  const c = canvas(L.W * k, L.H * k);
  if (p.alpha) paint(c.x, p, look, k); else c.x.drawImage(p.srcSmall, 0, 0, c.width, c.height);
  free(p.thumb);
  p.thumb = c;
  p.look = JSON.stringify([look.bg, look.shadow, look.frame, look.margin, look.blur]);
}
function drawCards() { $('cards').replaceChildren(...app.photos.map((p) => { p.card = null; return card(p); })); cardsText(); }
function card(p) {
  let c = p.card;
  if (!c) {
    c = p.card = document.createElement('div');
    c.innerHTML = '<button></button><button class="round"><svg><use href="#i-x"/></svg></button>';
    c.children[0].onclick = () => { if (p.state === 'bad') { p.state = 'new'; card(p); runBatch(); } else if (!running || p.state === 'done') openPhoto(p, 'bg'); };
    c.children[1].onclick = () => { p.gone = true; app.photos = app.photos.filter((x) => x !== p); c.remove(); if (!app.photos.length) goHome(); else cardsText(); };
  }
  c.className = `card ${p.state === 'done' ? '' : p.state === 'work' ? 'work wait' : 'wait'}`;
  const face = c.children[0];
  face.setAttribute('aria-label', p.name);
  face.replaceChildren(...(p.thumb ? [p.thumb] : []));
  const text = p.state === 'new' ? t('waitingTurn') : p.state === 'work' ? t('stCut') : p.state === 'bad' ? t('retry') : '';
  if (text) { const s = document.createElement('span'); s.className = 'tag'; s.textContent = text; face.append(s); }
  c.children[1].setAttribute('aria-label', t('remove'));
  return c;
}
function cardsText() {
  if (app.screen !== 'batch') return;
  const done = app.photos.filter((p) => p.state === 'done').length;
  const s = app.photos.find((p) => p.state === 'work')?.progress;
  let text = t('batchCount', { done, total: app.photos.length });
  if (s?.stage === 'download' && !s.fromDisk) text = t(s.waiting ? 'stWaiting' : 'stDownload', { done: mb(s.done), total: mb(s.total) });
  if ($('batchCount').textContent !== text) $('batchCount').textContent = text;
  for (const p of app.photos) card(p);
  controls();
}

// ---- saving -------------------------------------------------------------
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const photoOnly = () => app.screen === 'edit' && isPhotoView();
function outSize(p, res = save.res) {
  const L = photoOnly() ? { W: p.w, H: p.h } : layout(p, look);
  let k = Math.min(1, Math.sqrt(MAX_PIXELS / (L.W * L.H)));
  if (res === 'small') k = Math.min(k, 1080 / Math.max(L.W, L.H));
  return { k, w: Math.max(1, Math.round(L.W * k)), h: Math.max(1, Math.round(L.H * k)) };
}
async function finish(p) {
  const { k, w, h } = outSize(p);
  const c = canvas(w, h);
  if (save.format === 'jpeg') { c.x.fillStyle = '#FFFFFF'; c.x.fillRect(0, 0, w, h); }
  if (photoOnly()) c.x.drawImage(p.src, 0, 0, w, h);
  else paint(c.x, p, look, k, { full: true });
  const blob = await new Promise((r) => c.toBlob(r, MIME[save.format], 0.94));
  free(c);
  if (!blob) throw new Error('memory');
  return new File([blob], `${p.name}-H-RemoverPhoto.${EXT[save.format]}`, { type: blob.type });
}
function openSave() {
  if (photoOnly() && save.format === 'png') save.format = 'jpeg';
  else if (!photoOnly() && save.format === 'jpeg' && look.bg.kind === 'none') save.format = 'png';
  drawSave();
  $('dlg').showModal();
}
function drawSave() {
  const many = app.screen === 'batch';
  press($('formats'), (b) => b.dataset.format === save.format);
  press($('resolutions'), (b) => b.dataset.res === save.res);
  $('jpgNote').hidden = !(save.format === 'jpeg' && look.bg.kind === 'none' && !photoOnly());
  for (const [id, res] of [['resFull', 'full'], ['resSmall', 'small']]) {
    const s = !many && app.now?.src ? outSize(app.now, res) : null;
    $(id).textContent = s ? `${s.w}×${s.h}` : res === 'small' ? '≤ 1080 px' : '';
  }
  $('shareRow').hidden = many;
  drawSaveText();
}
function drawSaveText() {
  const many = app.screen === 'batch';
  $('dlgTitle').textContent = t(many ? 'dlAllTitle' : 'dlTitle');
  $('saveText').textContent = t(many ? 'saveZip' : 'save');
}
$('btnDownload').onclick = openSave;
for (const b of all('#formats button')) b.onclick = () => { save.format = b.dataset.format; drawSave(); };
for (const b of all('#resolutions button')) b.onclick = () => { save.res = b.dataset.res; drawSave(); };
function give(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function guarded(button, f) {
  if (button.disabled) return;
  button.disabled = true;
  try { await f(); } catch (e) {
    if (e.name !== 'AbortError') { console.error('[H! RemoverPhoto]', e); toast(t(e.message === 'memory' ? 'errMemory' : 'errOther')); }
  } finally { button.disabled = false; }
}
$('btnSave').onclick = () => guarded($('btnSave'), async () => {
  if (app.screen === 'batch') {
    const names = new Map(), files = [];
    const done = app.photos.filter((x) => x.state === 'done');
    for (const [i, p] of done.entries()) {
      $('saveText').textContent = `${i + 1} / ${done.length}`;
      await p.open();
      const f = await finish(p);
      makeThumb(p); await p.rest();
      const n = names.get(f.name) || 0;
      names.set(f.name, n + 1);
      files.push({ name: n ? f.name.replace(/(\.\w+)$/, `-${n + 1}$1`) : f.name, blob: f });
    }
    give(await zip(files), 'H-RemoverPhoto.zip');
    drawSaveText(); cardsText();
  } else { const f = await finish(app.now); give(f, f.name); }
  $('dlg').close();
  toast(t('saved'));
});
$('btnShare').onclick = () => guarded($('btnShare'), async () => { await navigator.share({ files: [await finish(app.now)] }); $('dlg').close(); });
$('btnCopy').onclick = () => guarded($('btnCopy'), async () => {
  const was = save.format;
  save.format = 'png';
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': finish(app.now) })]); } finally { save.format = was; }
  $('dlg').close();
  toast(t('copied'));
});
try { $('btnShare').hidden = !navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }); } catch { /* no sharing here */ }
$('btnCopy').hidden = !(navigator.clipboard?.write && window.ClipboardItem);
canvas(1, 1).toBlob((b) => { save.webp = b?.type === 'image/webp'; $('formats').querySelector('[data-format=webp]').hidden = !save.webp; }, 'image/webp');
for (const b of all('[data-close]')) b.onclick = () => b.closest('dialog').close();
for (const d of all('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
$('btnCredits').onclick = () => $('dlgCredits').showModal();

// ---- drop and paste -----------------------------------------------------
let over = 0;
addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { over++; $('drop').hidden = false; } });
addEventListener('dragleave', () => { over = Math.max(0, over - 1); if (!over) $('drop').hidden = true; });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); over = 0; $('drop').hidden = true; if (!app.busy || app.screen === 'batch') addFiles([...e.dataTransfer.files]); });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !app.busy) addFiles(f); });
addEventListener('beforeunload', (e) => { if (app.busy || app.now?.past.length) e.preventDefault(); });

// ---- the wipe on the first screen ---------------------------------------
const wipe = $('wipe');
let at = 55;
const setWipe = (v) => { at = clamp(v, 0, 100); wipe.style.setProperty('--at', `${at}%`); wipe.setAttribute('aria-valuenow', Math.round(at)); };
const slide = (e) => { const b = wipe.getBoundingClientRect(); setWipe(((e.clientX - b.left) / b.width) * 100); };
wipe.addEventListener('pointerdown', (e) => { wipe.setPointerCapture(e.pointerId); slide(e); });
wipe.addEventListener('pointermove', (e) => { if (wipe.hasPointerCapture(e.pointerId)) slide(e); });
wipe.addEventListener('keydown', (e) => { const s = { ArrowLeft: -4, ArrowRight: 4 }[e.key]; if (s) { e.preventDefault(); setWipe(at + s); } });

// ---- start --------------------------------------------------------------
{
  const page = document.body.dataset.page;
  let kept = null;
  kept = notes.get('lang');
  setLang(page || (LANGS[kept] ? kept : detect()));
  $('lang').onchange = () => {
    setLang($('lang').value);
    notes.set('lang', getLang());
    history.replaceState(null, '', `${root}${getLang()}/`);
    words();
  };
  words();
  if (died === 'cut') toast(t('lighter'));
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register(`${root}sw.js`, { scope: root }).then(async () => {
    // On hosts that can't send the isolation headers, the service worker adds
    // them. One reload, before any work, unlocks all the processor's cores.
    await navigator.serviceWorker.ready;
    if (!crossOriginIsolated && app.screen === 'home' && !sessionStorage.getItem('again')) {
      sessionStorage.setItem('again', '1');
      location.reload();
    }
  }).catch(() => {});
}
