import { t, setLang, getLang, detect, LANGS, RTL } from './i18n.js';
import { Photo, FRAMES, SPARE_PIXELS, MAX_PIXELS, layout, paint, canvas, free, decode, readBox, writeBox } from './photo.js';
import { eraseBox, resample } from './imaging.js';
import { $, all, app, clamp, newLook, notes } from './state.js';
import { ask, stop, turn, cut, died } from './jobs.js';
import { view, on, draw, reveal, fit, zoomBy, showBrush, lift, isPhotoView } from './stage.js';

const desktop = window.desktop;
const COLOURS = ['#FFFFFF', '#000000', '#E8E2D6', '#D6A44A', '#C62F2F', '#2F6DB5', '#3B8F5A', '#F2B8C6'];
const GRADIENTS = [['#F7F6F2', '#B7B1A6'], ['#F3D9A4', '#D6A44A'], ['#BFE3F2', '#4E8FC0'], ['#F6C6B5', '#D9617B'], ['#CDE8C9', '#3B8F5A']];
const save = { format: 'png', res: 'full', many: false };
// The look new photos start with: the last one used.
let look = newLook();

// ---- words ---------------------------------------------------------------
function words() {
  const l = getLang();
  document.documentElement.lang = l;
  document.documentElement.dir = RTL.has(l) ? 'rtl' : 'ltr';
  for (const e of all('[data-i18n]')) e.textContent = t(e.dataset.i18n);
  for (const e of all('[data-i18n-label]')) { e.setAttribute('aria-label', t(e.dataset.i18nLabel)); if (e.tagName === 'BUTTON') e.title = t(e.dataset.i18nLabel); }
  for (const e of all('[data-i18n-title]')) e.title = t(e.dataset.i18nTitle);
  $('version').textContent = t('version', { v: desktop.version });
  $('lang').value = l;
  desktop.words({ closeAsk: t('closeAsk'), closeText: t('closeText'), closeStay: t('closeStay'), closeGo: t('closeGo') });
  drawFrames(); drawEnhanceSizes(); drawTiles(); drawSave(); status();
}
const time = (s) => (s < 90 ? t('sec', { n: Math.max(1, Math.round(s)) }) : t('min', { n: Math.round(s / 60) }));

let toastTimer;
function toast(text, label, act) {
  const [words_, button] = $('toast').children;
  words_.textContent = text;
  button.hidden = !label;
  button.textContent = label || '';
  button.onclick = () => { $('toast').hidden = true; act(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, Math.max(label ? 7000 : 3500, text.length * 75));
}

let cutting = false; // photos are being cut out
const wholeTool = () => app.tab === 'erase' || app.tab === 'enhance';

// ---- jobs on a photo -----------------------------------------------------
/** What the AI is doing on the photo on screen: read from the photo's own job. */
function status() {
  const j = app.now?.job || (cutting && app.now && needs(app.now) && !wholeTool() ? { op: 'cut', stage: 'wait' } : null);
  $('status').hidden = !j;
  if (!j) return;
  const { op, stage, part } = j;
  let text = t({ wait: 'stQueue', open: 'stOpen', error: j.key }[stage] || { cut: 'stCut', erase: 'stErase', enhance: 'stEnhance' }[op], { pct: Math.floor((part || 0) * 100) });
  if (stage === 'work' && j.left) text += ` · ${t('stLeft', { time: time(j.left) })}`;
  if ($('statusText').textContent !== text) $('statusText').textContent = text;
  const known = op === 'enhance' && stage === 'work';
  $('meter').hidden = stage === 'error' || stage === 'wait';
  $('meter').classList.toggle('busy', !known);
  $('meter').style.setProperty('--part', part || 0);
  $('btnStop').hidden = !(op === 'enhance' && stage !== 'error');
  $('btnRetry').hidden = stage !== 'error';
}
/** Run one job on a photo in its turn, showing its progress and its errors. */
async function job(p, op, pressed, work) {
  const j = p.job = { op, stage: 'wait', part: 0 };
  const show = () => { if (app.now === p) status(); tile(p); };
  controls();
  // "Waiting for the other photo" only shows when there is one.
  const wait = setTimeout(show, 150);
  let began = 0;
  try {
    return await turn(pressed, async () => {
      clearTimeout(wait);
      if (p.gone || j.stopped) return null;
      j.stage = 'open';
      show();
      return work((data, move) => {
        const run = ask(op, data, move, (now) => {
          if (now.stage === 'work' && !now.part) began = performance.now();
          Object.assign(j, now);
          if (op === 'enhance' && now.part) j.left = ((performance.now() - began) / 1000 / now.part) * (1 - now.part);
          show();
        });
        j.id = run.id;
        return run;
      });
    });
  } finally {
    clearTimeout(wait);
    if (p.job === j) p.job = null;
    show(); controls(); draw();
  }
}
function fail(p, op, e, retry) {
  console.error('[H! RemoverPhoto]', e.message, e.detail || e.stack || '');
  p.job = { op, stage: 'error', key: { files: 'errFiles', memory: 'errMemory' }[e.message] || 'errOther', retry };
  if (app.now === p) status();
  tile(p); controls();
}
$('btnRetry').onclick = () => { const { retry } = app.now.job; app.now.job = null; status(); controls(); retry(); };
$('btnStop').onclick = () => { const j = app.now?.job; if (j) { j.stopped = true; if (j.id) stop(j.id); } };
const busy = (p = app.now) => !!p?.settling || (!!p?.job && p.job.stage !== 'error');

// ---- opening photos ------------------------------------------------------
let wanted = 'bg';
function choose(tab) { wanted = tab; $('file').value = ''; $('file').click(); }
$('pick').onclick = () => choose('bg');
$('pickErase').onclick = () => choose('erase');
$('pickEnhance').onclick = () => choose('enhance');
$('btnMore').onclick = () => choose(app.tab);
$('file').onchange = () => addFiles([...$('file').files], wanted);

async function addFiles(files, tab = app.screen === 'edit' ? app.tab : 'bg') {
  files = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif|avif|jxl)$/i.test(f.name));
  if (!files.length) return;
  const added = files.map((f) => new Photo(f, app.together ? look : copyLook(look)));
  app.photos.push(...added);
  drawTiles();
  await select(added[0], tab);
  for (const p of added) await peek(p);
}
/** A copy of a look that shares only the background picture. */
const copyLook = (l) => ({ ...l, bg: { ...l.bg } });
/** Small picture of a photo that waits its turn. */
async function peek(p) {
  if (p.thumb || p.src || p.gone || p.state === 'bad') return;
  try {
    const b = await decode(p.file), w = b.width || b.naturalWidth, h = b.height || b.naturalHeight;
    if (!p.thumb) {
      const k = Math.min(1, 220 / Math.min(w, h));
      const c = canvas(w * k, h * k);
      c.x.drawImage(b, 0, 0, c.width, c.height);
      p.thumb = c;
      tile(p);
    }
    b.close?.();
  } catch { if (!p.src) bad(p); }
}
/** A file that is no photo leaves the list with a message. */
function bad(p) {
  toast(t('errFile', { name: p.fileName }));
  p.state = 'bad';
  remove(p, false);
}

/** Name and size above the picture. The name stands apart, so an Arabic name
 *  and the numbers after it don't change places. */
function fileInfo(p) {
  const name = document.createElement('bdi');
  name.textContent = p.fileName;
  $('fileInfo').replaceChildren(name, p.w ? ` · ${p.w} × ${p.h}` : '');
  $('fileInfo').title = p.fileName;
}
/** Bring a photo to the middle. */
async function select(p, tab = app.tab) {
  lift();
  app.now = p;
  look = p.look;
  app.hole = null;
  app.wipe = null;
  app.zoom = { s: 1, x: 0, y: 0 };
  p.used = performance.now();
  show('edit');
  status(); drawTiles(); draw();
  setTab(tab);
  status();
  fileInfo(p);
  try { await p.open(); } catch { if (!p.gone) bad(p); return; }
  tile(p);
  if (app.now !== p) return tidy();
  if (p.shrunk && !p.told) { p.told = true; toast(t('shrunk', { w: p.w, h: p.h })); }
  fileInfo(p);
  drawFrames(); drawEnhanceSizes(); controls(); draw();
  keepCutting();
  tidy();
}
/** Photos that are out of sight leave memory, oldest first. */
async function tidy() {
  let room = SPARE_PIXELS;
  for (const p of app.photos.filter((x) => x.src && x !== app.now && !x.job && !x.settling && !x.saving).sort((a, b) => b.used - a.used)) {
    room -= p.w * p.h;
    if (room < 0 && p !== app.now) await p.rest();
  }
}

function show(screen) {
  if (app.screen === screen) return;
  app.screen = screen;
  document.body.dataset.screen = screen;
  $('home').hidden = screen !== 'home';
  $('edit').hidden = screen !== 'edit';
}

function remove(p, undo = true) {
  const at = app.photos.indexOf(p);
  if (at < 0) return;
  app.photos.splice(at, 1);
  p.gone = true;
  if (p.job?.id) stop(p.job.id);
  const next = app.photos[Math.min(at, app.photos.length - 1)];
  if (app.now === p) {
    lift();
    app.now = null;
    if (next) select(next); else { look = newLook(); show('home'); $('pick').focus({ focusVisible: false }); }
  }
  drawTiles(); controls();
  const wipeOut = () => { if (p.gone) for (const k of ['src', 'srcSmall', 'cut', 'cutSmall', 'thumb', 'thumbCut', 'first']) { free(p[k]); p[k] = null; } };
  if (!undo) return wipeOut();
  const late = setTimeout(wipeOut, 7500);
  toast(t('removed', { name: p.fileName }), t('undo'), () => {
    clearTimeout(late);
    p.gone = false;
    app.photos.splice(Math.min(at, app.photos.length), 0, p);
    drawTiles();
    select(p);
  });
}

// ---- cutting out ---------------------------------------------------------
const needs = (p) => p.state === 'new' && !p.job;
/** One photo after another; the one on screen goes first. A photo opened for
 *  erasing or sharpening is only cut out once a cut-out tool is chosen. */
async function keepCutting() {
  if (cutting) return;
  cutting = true;
  try {
    for (;;) {
      const p = app.now && needs(app.now) && !wholeTool() ? app.now : app.photos.find((x) => needs(x) && x !== app.now);
      if (!p) break;
      await cutPhoto(p);
      if (p !== app.now) await tidy();
    }
  } finally { cutting = false; }
}
async function cutPhoto(p) {
  p.state = 'cutting';
  try {
    const r = await job(p, 'cut', false, async (start) => {
      try { await p.open(); } catch { bad(p); return null; }
      const answer = await cut(p, start);
      if (answer && !p.gone) await p.setAlpha(new Uint8ClampedArray(answer.alpha));
      return answer;
    });
    if (!r || p.gone) { if (p.state === 'cutting') p.state = 'new'; return; }
    p.state = 'done';
    if (app.now === p) {
      if (!r.found) { toast(t('notFound')); app.brush = 'keep'; setTab('edges'); } else if (!isPhotoView()) reveal();
      drawFrames(); draw();
    }
    tile(p); controls();
  } catch (e) {
    p.state = 'stuck';
    fail(p, 'cut', e, () => { p.state = 'new'; keepCutting(); });
  }
}

// ---- edits ---------------------------------------------------------------
/** The photo changed and its cut-out is being coloured again: show the change
 *  now, and let nothing else touch the photo until it is done. */
async function showWhile(p, work) {
  if (p.settling) { controls(); tile(p); draw(); }
  // Without its cut-out the photo counts as new and is cut out again.
  try { await work; } catch (e) { if (!p.alpha && p.state === 'done') p.state = 'new'; throw e; }
}
function edited(p) { p.unsaved = true; tell(); controls(); }
const tell = () => desktop.unsaved(app.photos.some((p) => p.unsaved));
on.change = () => controls();
on.touched = (p) => { p.thumbNow(); tile(p); edited(p); };

$('btnEraseClear').onclick = () => { app.hole = null; controls(); draw(); };
$('btnErase').onclick = () => runErase(app.now, app.hole);
async function runErase(p, hole) {
  if (!p || !hole || busy(p)) return;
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
    const r = await job(p, 'erase', true, (start) => start({ rgba: was.data.slice().buffer, mask: mask.slice().buffer, w: b.w, h: b.h }, []));
    if (!r || p.gone) return;
    keepFirst(p);
    const now = new ImageData(new Uint8ClampedArray(r.rgba), b.w, b.h);
    const alpha = p.alpha ? fillAlpha(p, b, mask) : null;
    const oldAlpha = p.alpha ? readBox(p.alpha, p.w, b) : null;
    const put = async (px, a) => {
      p.src.x.putImageData(px, b.x, b.y);
      p.refreshSrc();
      if (a) { const full = p.alpha; writeBox(full, p.w, b, a); await p.setAlpha(full); }
    };
    if (app.now === p) app.hole = null;
    await showWhile(p, put(now, alpha));
    p.edited = true;
    p.remember({ bytes: was.data.length * 2, go: (back) => (back ? put(was, oldAlpha) : put(now, alpha)) });
    edited(p); tile(p); draw();
  } catch (e) { fail(p, 'erase', e, () => runErase(p, hole)); }
}
/** After erasing: is the hole now part of the subject or of the background?
 *  What surrounds it decides. */
function fillAlpha(p, b, mask) {
  const a = readBox(p.alpha, p.w, b);
  const n = 160, s = resample(mask, b.w, b.h, 1, n, n), q = resample(a, b.w, b.h, 1, n, n);
  let yes = 0, no = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (s[y * n + x] > 20) continue;
    let near = false;
    for (let j = -3; j <= 3 && !near; j++) for (let i = -3; i <= 3; i++) if (s[clamp(y + j, 0, n - 1) * n + clamp(x + i, 0, n - 1)] > 100) { near = true; break; }
    if (near) { if (q[y * n + x] > 127) yes++; else no++; }
  }
  const v = yes > no ? 255 : 0;
  for (let i = 0; i < a.length; i++) if (mask[i]) a[i] = v;
  return a;
}
/** The photo as it came, small, for comparing after erasing or sharpening. */
function keepFirst(p) {
  if (p.first) return;
  p.first = canvas(p.srcSmall.width, p.srcSmall.height);
  p.first.x.drawImage(p.srcSmall, 0, 0);
}

const targets = (p) => [1, 2, 4].filter((n) => n === 1 || p.w * p.h * n * n <= MAX_PIXELS);
let target = 2;
function drawEnhanceSizes() {
  const p = app.now, box = $('enhanceSize');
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
    b.classList.toggle('on', n === target);
    b.setAttribute('aria-pressed', n === target);
    b.onclick = () => { target = n; drawEnhanceSizes(); };
    box.append(b);
  }
}
$('btnEnhance').onclick = () => runEnhance(app.now, target);
async function runEnhance(p, times) {
  if (!p?.src || busy(p)) return;
  const outW = p.w * times, outH = p.h * times;
  // The model draws four times bigger, so a large photo is worked on from a smaller copy.
  const k = Math.min(1, Math.sqrt(0.75e6 / (p.w * p.h)));
  const w = Math.max(8, Math.round(p.w * k)), h = Math.max(8, Math.round(p.h * k));
  const c = canvas(w, h, true);
  c.x.drawImage(p.src, 0, 0, w, h);
  const px = c.x.getImageData(0, 0, w, h);
  free(c);
  try {
    const r = await job(p, 'enhance', true, (start) => start({ rgba: px.data.buffer, w, h, outW, outH }, [px.data.buffer]));
    if (!r || r.stopped || p.gone) return;
    keepFirst(p);
    const old = { src: p.src, alpha: p.alpha, w: p.w, h: p.h };
    const next = canvas(outW, outH, true);
    next.x.putImageData(new ImageData(new Uint8ClampedArray(r.rgba), outW, outH), 0, 0);
    const alpha = p.alpha ? Uint8ClampedArray.from(resample(p.alpha, p.w, p.h, 1, outW, outH)) : null;
    const now = { src: next, alpha, w: outW, h: outH };
    const put = async (v) => {
      const f = v.w / p.w;
      p.offset = { x: p.offset.x * f, y: p.offset.y * f };
      p.src = v.src; p.w = v.w; p.h = v.h;
      p.refreshSrc();
      p.alpha = null;
      if (app.now === p) { drawEnhanceSizes(); fileInfo(p); }
      if (v.alpha) await p.setAlpha(v.alpha); else { free(p.cut); p.cut = null; }
    };
    await showWhile(p, put(now));
    p.edited = true;
    p.remember({ bytes: (old.w * old.h + outW * outH) * 4, go: (back) => put(back ? old : now) });
    app.wipe = null;
    edited(p); tile(p); draw();
  } catch (e) { fail(p, 'enhance', e, () => runEnhance(p, times)); }
}

// ---- tools and controls --------------------------------------------------
function setTab(tab) {
  app.tab = tab;
  for (const b of all('#tabs button')) { b.setAttribute('aria-selected', b.dataset.tab === tab); b.tabIndex = b.dataset.tab === tab ? 0 : -1; }
  for (const s of all('.inspector section')) s.hidden = !s.dataset.for.split(' ').includes(tab);
  view.style.cursor = tab === 'edges' || tab === 'erase' ? 'none' : 'grab';
  if (tab === 'enhance') drawEnhanceSizes();
  controls(); draw();
  keepCutting();
}
for (const b of all('#tabs button')) b.onclick = () => { lift(); fit(); setTab(b.dataset.tab); };
$('tabs').addEventListener('keydown', (e) => {
  const list = all('#tabs button'), i = list.indexOf(document.activeElement);
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (i < 0 || !step) return;
  e.preventDefault();
  const n = list[(i + step + list.length) % list.length];
  n.focus(); n.click();
});

const press = (box, f) => { for (const b of all('button', box)) { b.classList.toggle('on', f(b)); b.setAttribute('aria-pressed', f(b)); } };
function controls() {
  const p = app.now, off = busy(p), l = p?.look || look, many = app.photos.length > 1;
  $('btnUndo').disabled = off || !p?.past.length;
  $('btnRedo').disabled = off || !p?.future.length;
  $('btnErase').disabled = off || !app.hole;
  $('btnEraseClear').disabled = off || !app.hole;
  $('btnEnhance').disabled = off || !p?.src;
  $('btnSave').disabled = off || !p?.src || !(p.alpha || wholeTool());
  $('togetherRow').hidden = !many;
  $('btnSaveAll').hidden = !many;
  $('btnSaveAll').disabled = !app.photos.some((x) => x.state === 'done');
  const kind = l.bg.kind === 'gradient' ? 'colour' : l.bg.kind, value = String(l.bg.value);
  press($('bgKinds'), (b) => b.dataset.bg === kind);
  press($('colours'), (b) => kind === 'colour' && b.dataset.value === value);
  $('anyColour').classList.toggle('on', kind === 'colour' && !all('#colours button').some((b) => b.dataset.value === value));
  press($('shadows'), (b) => b.dataset.shadow === l.shadow);
  press($('brushMode'), (b) => b.dataset.brush === app.brush);
  press($('frames'), (b) => b.dataset.frame === l.frame);
  $('blurRow').hidden = kind !== 'blur';
  range($('blurAmount'), l.blur);
  range($('margin'), l.frame === 'original' ? 0 : l.margin);
  range($('brushSize'), app.brushSize);
  range($('eraseSize'), app.eraseSize);
}
/** Put a slider at a value, with its gold part and its number. */
function range(e, v) {
  e.value = v;
  e.style.setProperty('--v', `${((e.value - e.min) / (e.max - e.min)) * 100}%`);
  const n = e.parentElement.querySelector('b');
  if (n) n.textContent = `${Math.round(v)}${e.dataset.unit || ''}`;
}
/** Change the look of this photo, and of all of them while they go together. */
function change(set) {
  const p = app.now;
  if (!p) return;
  Object.assign(p.look, set);
  look = p.look;
  controls(); draw();
  for (const x of app.photos) if (x.look === p.look) tile(x);
}
$('together').onchange = (e) => {
  app.together = e.target.checked;
  for (const p of app.photos) p.look = app.together ? app.now.look : copyLook(p.look);
  look = app.now.look;
  controls(); drawTiles();
};
for (const b of all('#bgKinds button')) b.onclick = () => {
  const kind = b.dataset.bg;
  if (kind === 'image') { $('fileBg').value = ''; $('fileBg').click(); return; }
  if (kind === 'colour') { if (!['colour', 'gradient'].includes(app.now.look.bg.kind)) change({ bg: { kind: 'gradient', value: GRADIENTS[1] } }); return; }
  change({ bg: { kind } });
};
$('fileBg').onchange = async () => {
  const f = $('fileBg').files[0];
  if (!f) return;
  try {
    const b = await decode(f), w = b.width || b.naturalWidth, h = b.height || b.naturalHeight, k = Math.min(1, 6000 / Math.max(w, h));
    const c = canvas(w * k, h * k), s = Math.min(1, 220 / Math.min(w, h)), small = canvas(w * s, h * s);
    c.x.drawImage(b, 0, 0, c.width, c.height);
    small.x.drawImage(c, 0, 0, small.width, small.height);
    change({ image: c, imageUrl: small.toDataURL('image/jpeg', 0.8), bg: { kind: 'image' } });
  } catch { toast(t('errFile', { name: f.name })); }
};
function swatch(value, background, set) {
  const b = document.createElement('button');
  b.className = 'sw'; b.dataset.value = value; b.style.background = background;
  b.setAttribute('aria-label', String(value).replace(',', ' '));
  b.onclick = () => change({ bg: set });
  $('colours').append(b);
}
for (const c of COLOURS) swatch(c, c, { kind: 'colour', value: c });
for (const g of GRADIENTS) swatch(g, `linear-gradient(192deg, ${g})`, { kind: 'gradient', value: g });
{
  const any = document.createElement('label');
  any.className = 'sw any'; any.id = 'anyColour';
  any.innerHTML = '<span class="sr" data-i18n="bgCustom"></span><input type="color" value="#7A5CC4">';
  any.lastChild.oninput = (e) => change({ bg: { kind: 'colour', value: e.target.value.toUpperCase() } });
  $('colours').append(any);
}
for (const b of all('#shadows button')) b.onclick = () => change({ shadow: b.dataset.shadow });
for (const b of all('#brushMode button')) b.onclick = () => { app.brush = b.dataset.brush; controls(); };
$('blurAmount').oninput = (e) => change({ blur: +e.target.value });
$('margin').oninput = (e) => change({ margin: +e.target.value, ...(app.now.look.frame === 'original' ? { frame: 'trim' } : {}) });
for (const id of ['brushSize', 'eraseSize']) {
  $(id).oninput = (e) => { app[id] = +e.target.value; controls(); showBrush(true); };
  $(id).onchange = () => showBrush(false);
}
$('btnCentre').onclick = () => { app.now.offset = { x: 0, y: 0 }; draw(); };

function drawFrames() {
  $('frames').replaceChildren(...FRAMES.map((f) => {
    const b = document.createElement('button');
    const a = f.a || (f.id === 'original' && app.now?.w ? app.now.w / app.now.h : 1.25), h = Math.min(32, 34 / a), w = h * a;
    b.className = 'frame'; b.dataset.frame = f.id;
    b.innerHTML = '<i></i><span></span><small dir="ltr"></small>';
    b.children[0].style.cssText = `--w:${w.toFixed(1)}px;--h:${h.toFixed(1)}px`;
    b.children[1].textContent = t(f.name);
    b.children[2].textContent = f.note || '';
    b.onclick = () => { if (app.now) app.now.offset = { x: 0, y: 0 }; fit(); change({ frame: f.id }); };
    return b;
  }));
  controls();
}

async function travel(back) {
  const p = app.now, step = !busy() && p?.travel(back);
  if (!step) return;
  app.hole = null;
  try { await showWhile(p, step.done); } catch (e) { return fail(p, 'cut', e, () => { p.state = 'new'; keepCutting(); }); }
  p.thumbNow(); tile(p); edited(p); draw();
}
$('btnUndo').onclick = () => travel(true);
$('btnRedo').onclick = () => travel(false);
const compare = (yes) => { if (app.comparing !== yes) { app.comparing = yes; draw(); } };
$('btnCompare').addEventListener('pointerdown', (e) => { $('btnCompare').setPointerCapture(e.pointerId); compare(true); });
for (const n of ['pointerup', 'pointercancel', 'blur', 'keyup']) $('btnCompare').addEventListener(n, () => compare(false));
$('btnCompare').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); compare(true); } });
$('btnFit').onclick = fit;

// ---- the strip of photos -------------------------------------------------
function drawTiles() {
  const box = $('tiles');
  const want = app.photos.map((p) => tile(p));
  for (const c of [...box.children]) if (!want.includes(c)) c.remove();
  want.forEach((c, i) => { if (box.children[i] !== c) box.insertBefore(c, box.children[i] || null); });
  if (app.now?.tile?.isConnected) app.now.tile.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  count();
}
function count() {
  const done = app.photos.filter((p) => p.state === 'done').length, n = app.photos.length;
  const text = n > 1 ? t('batchCount', { done, total: n }) : '';
  if ($('count').textContent !== text) $('count').textContent = text;
}
function tile(p) {
  let c = p.tile;
  if (!c) {
    c = p.tile = document.createElement('div');
    c.className = 'tile';
    c.setAttribute('role', 'option');
    c.innerHTML = '<div class="pics"></div><div class="meter busy"><i></i></div><button class="x" tabindex="-1"><svg><use href="#i-x"/></svg></button>';
    c.onclick = () => { if (app.now !== p) select(p); };
    c.lastChild.onclick = (e) => { e.stopPropagation(); remove(p); };
    c.title = p.fileName;
    c.setAttribute('aria-label', p.fileName);
  }
  const { bg, imageUrl } = p.look, shown = app.now === p, cutOut = p.state === 'done' && p.thumbCut;
  c.setAttribute('aria-selected', shown);
  c.tabIndex = shown ? 0 : -1;
  c.classList.toggle('wait', !cutOut && p.state !== 'done' && !(shown && !busy(p)));
  c.style.background = !cutOut ? 'var(--carbon-4)' : bg.kind === 'colour' ? bg.value : bg.kind === 'gradient' ? `linear-gradient(192deg, ${bg.value})` : bg.kind === 'image' ? `url(${imageUrl}) center / cover` : '';
  const back = !cutOut || bg.kind === 'blur' ? p.thumb : null;
  if (back) back.className = cutOut ? 'back blur' : 'back';
  const pics = [back, cutOut].filter(Boolean), box = c.firstChild;
  if (pics.length !== box.children.length || pics.some((x, i) => box.children[i] !== x)) box.replaceChildren(...pics);
  const m = c.children[1], j = p.job;
  m.hidden = !j || !busy(p) || j.stage === 'wait';
  if (j) { m.classList.toggle('busy', !(j.op === 'enhance' && j.stage === 'work')); m.style.setProperty('--part', j.part || 0); }
  c.lastChild.setAttribute('aria-label', t('remove'));
  c.lastChild.title = t('remove');
  count();
  return c;
}
$('tiles').addEventListener('keydown', (e) => {
  const i = app.photos.indexOf(app.now), rtl = document.documentElement.dir === 'rtl' ? -1 : 1;
  const step = { ArrowRight: rtl, ArrowLeft: -rtl }[e.key];
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(app.now); app.now?.tile.focus(); }
  if (!step || !app.photos[i + step]) return;
  e.preventDefault();
  select(app.photos[i + step]);
  app.now.tile.focus();
});
$('tiles').addEventListener('wheel', (e) => { if (!e.deltaX) $('tiles').scrollLeft += e.deltaY * (document.documentElement.dir === 'rtl' ? -1 : 1); }, { passive: true });

// ---- saving --------------------------------------------------------------
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
/** The erase and sharpen tools save the whole photo, the others the cut-out. */
const whole = (p) => !p.alpha || (!save.many && isPhotoView());
function outSize(p, res = save.res) {
  const L = whole(p) ? { W: p.w, H: p.h } : layout(p);
  let k = Math.min(1, Math.sqrt(MAX_PIXELS / (L.W * L.H)));
  if (res === 'small') k = Math.min(k, 1080 / Math.max(L.W, L.H));
  return { k, w: Math.max(1, Math.round(L.W * k)), h: Math.max(1, Math.round(L.H * k)) };
}
async function finish(p, format = save.format) {
  const { k, w, h } = outSize(p);
  const c = canvas(w, h);
  if (format === 'jpeg') { c.x.fillStyle = '#FFFFFF'; c.x.fillRect(0, 0, w, h); }
  if (whole(p)) c.x.drawImage(p.src, 0, 0, w, h);
  else paint(c.x, p, p.look, k, { full: true });
  const blob = await new Promise((r) => c.toBlob(r, MIME[format], 0.94));
  free(c);
  if (!blob) throw new Error('memory');
  return blob;
}
const clear = (p) => p?.look.bg.kind === 'none' && !whole(p);
function openSave(many) {
  save.many = many;
  const list = many ? app.photos : [app.now];
  if (!many && whole(app.now) && save.format === 'png') save.format = 'jpeg';
  else if (save.format === 'jpeg' && list.some(clear)) save.format = 'png';
  drawSave();
  $('dlgSave').showModal();
}
function drawSave() {
  $('dlgTitle').textContent = t(save.many ? 'saveAll' : 'savePhoto');
  $('btnWhere').lastElementChild.textContent = t('where');
  press($('formats'), (b) => b.dataset.format === save.format);
  press($('resolutions'), (b) => b.dataset.res === save.res);
  const list = save.many ? app.photos : [app.now];
  $('jpgNote').hidden = !(save.format === 'jpeg' && app.now && list.some(clear));
  for (const [id, res] of [['resFull', 'full'], ['resSmall', 'small']]) {
    const s = !save.many && app.now?.src ? outSize(app.now, res) : null;
    $(id).textContent = s ? `${s.w}×${s.h}` : res === 'small' ? '≤ 1080 px' : '';
  }
  $('btnCopy').hidden = save.many;
}
$('btnSave').onclick = () => openSave(false);
$('btnSaveAll').onclick = () => openSave(true);
for (const b of all('#formats button')) b.onclick = () => { save.format = b.dataset.format; drawSave(); };
for (const b of all('#resolutions button')) b.onclick = () => { save.res = b.dataset.res; drawSave(); };
let saving = false;
async function guarded(f) {
  if (saving) return;
  saving = true;
  for (const b of all('#dlgSave button')) b.disabled = true;
  try { await f(); } catch (e) {
    console.error('[H! RemoverPhoto]', e.message, e.stack || '');
    toast(t({ memory: 'errMemory', save: 'errSave' }[e.message] || 'errOther'));
  } finally {
    saving = false;
    for (const b of all('#dlgSave button')) b.disabled = false;
    drawSave();
    $('dlgSave').close();
  }
}
const written = (p) => { p.unsaved = false; tell(); };
async function write(place, name, blob) {
  const r = await desktop.write(place, name, save.format, await blob.arrayBuffer());
  if (!r) throw new Error('save');
  return r;
}
$('btnWhere').onclick = () => guarded(async () => {
  if (!save.many) {
    const p = app.now, place = await desktop.pickFile(`${p.name}-edited`, save.format);
    if (!place) return;
    await write(place, null, await finish(p));
    written(p);
    return toast(t('saved'), t('reveal'), () => desktop.reveal(place));
  }
  const place = await desktop.pickFolder();
  if (!place) return;
  const done = app.photos.filter((x) => x.state === 'done');
  let n = 0;
  for (const p of done) {
    $('btnWhere').lastElementChild.textContent = `${n + 1} / ${done.length}`;
    p.saving = true;
    try { await p.open(); await p.settling; await write(place, `${p.name}-edited`, await finish(p)); written(p); n++; } finally { p.saving = false; }
    await tidy();
  }
  toast(t('savedAll', { n }), t('reveal'), () => desktop.reveal(place));
});
$('btnCopy').onclick = () => guarded(async () => {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': finish(app.now, 'png') })]);
  toast(t('copied'));
});

// ---- windows, dropping, keys ---------------------------------------------
for (const b of all('[data-close]')) b.onclick = () => { if (!saving) b.closest('dialog').close(); };
for (const d of all('dialog')) {
  d.addEventListener('pointerdown', (e) => { if (e.target === d && !saving) d.close(); });
  d.addEventListener('cancel', (e) => { if (saving) e.preventDefault(); });
}
$('btnAbout').onclick = () => $('dlgAbout').showModal();
$('btnCode').onclick = () => desktop.code();

let over = 0;
const carries = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
const modal = () => document.querySelector('dialog[open]');
addEventListener('dragenter', (e) => { if (carries(e) && !modal()) { over++; $('drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (carries(e)) { over = Math.max(0, over - 1); if (!over) $('drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault();
  over = 0;
  $('drop').hidden = true;
  if (modal()) return;
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter(Boolean);
  addFiles((await Promise.all(entries.map(filesIn))).flat());
});
/** The files of a dropped item: itself, or everything inside a folder. */
async function filesIn(entry) {
  if (entry.isFile) return [await new Promise((r, no) => entry.file(r, no))];
  const reader = entry.createReader(), out = [];
  for (let part; (part = await new Promise((r, no) => reader.readEntries(r, no))).length;) for (const x of part) out.push(...await filesIn(x));
  return out;
}
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !modal()) addFiles(f); });

addEventListener('keydown', (e) => {
  if (modal()) return;
  // The letter as typed; on an Arabic or Hindi keyboard, the key's own place.
  const mod = e.ctrlKey || e.metaKey, k = /^[a-z]$/i.test(e.key) ? `Key${e.key.toUpperCase()}` : e.code;
  if (mod && k === 'KeyO') { e.preventDefault(); return choose(app.screen === 'edit' ? app.tab : 'bg'); }
  if (app.screen !== 'edit') return;
  const act = mod && k === 'KeyZ' ? () => travel(!e.shiftKey)
    : mod && k === 'KeyY' ? () => travel(false)
      : mod && k === 'KeyS' ? () => { const b = $(e.shiftKey ? 'btnSaveAll' : 'btnSave'); if (!b.disabled && !b.hidden) b.click(); }
        : mod && k === 'Digit0' ? fit
          : mod && (k === 'Equal' || k === 'NumpadAdd') ? () => zoomBy(1.25)
            : mod && (k === 'Minus' || k === 'NumpadSubtract') ? () => zoomBy(0.8)
              : !mod && k === 'Space' && document.activeElement === view ? () => { app.space = true; }
                : !mod && (k === 'BracketLeft' || k === 'BracketRight') ? () => {
                  const s = app.tab === 'erase' ? 'eraseSize' : 'brushSize';
                  app[s] = clamp(app[s] + (k === 'BracketRight' ? 6 : -6), +$(s).min, +$(s).max);
                  controls(); draw();
                } : null;
  if (act) { e.preventDefault(); act(); }
});
addEventListener('keyup', (e) => { if (e.code === 'Space') app.space = false; });

// ---- the line on the first screen ----------------------------------------
const wipe = $('wipe');
let at = 0;
// `at` counts from the outer edge: how much of the photo is still untouched.
const setWipe = (v) => {
  at = clamp(v, 8, 84);
  wipe.style.setProperty('--at', `${document.documentElement.dir === 'rtl' ? at : 100 - at}%`);
  wipe.setAttribute('aria-valuenow', Math.round(at));
};
const slide = (e) => { const b = wipe.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 100; setWipe(document.documentElement.dir === 'rtl' ? x : 100 - x); };
wipe.addEventListener('pointerdown', (e) => { wipe.setPointerCapture(e.pointerId); slide(e); });
wipe.addEventListener('pointermove', (e) => { if (wipe.hasPointerCapture(e.pointerId)) slide(e); });
wipe.addEventListener('keydown', (e) => {
  const s = { ArrowLeft: -4, ArrowRight: 4 }[e.key];
  if (s) { e.preventDefault(); setWipe(at + (document.documentElement.dir === 'rtl' ? s : -s)); }
});

// ---- start ---------------------------------------------------------------
document.documentElement.classList.add(desktop.system);
for (const [l, name] of Object.entries(LANGS)) $('lang').append(new Option(name, l));
setLang(LANGS[notes.get('lang')] ? notes.get('lang') : detect(desktop.languages));
$('lang').onchange = () => { setLang($('lang').value); notes.set('lang', getLang()); words(); setWipe(at); };
setTab('bg');
words();
setWipe(62);
if (died === 'cut') toast(t('lighter'));
await document.fonts.ready;
document.body.dataset.ready = '1';
