// The picture in the middle: drawing it, and painting, moving and zooming on it.
import { $, app, clamp } from './state.js';
import { layout, paint, canvas, readBox, writeBox } from './photo.js';

export const view = $('view');
const stage = $('stage'), vx = view.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** app.js sets this: called when the pointer changed something on the photo. */
export const on = { change() {}, touched() {} };

/** The erase and sharpen tools work on the whole photo, the others on the cut-out. */
export const isPhotoView = () => app.tab === 'erase' || app.tab === 'enhance' || !app.now?.alpha;
const shape = (p) => (isPhotoView() || app.tab === 'edges' ? { W: p.w, H: p.h, x: 0, y: 0 } : layout(p));

/** Screen position of the picture: scale and top-left corner, in CSS pixels. */
function place(p = app.now) {
  const L = shape(p), w = stage.clientWidth, h = stage.clientHeight;
  const top = 54, bottom = 24, side = 28;
  const fit = Math.min((w - side * 2) / L.W, (h - top - bottom) / L.H);
  const k = fit * app.zoom.s;
  return { L, k, x: w / 2 - (L.W * k) / 2 + app.zoom.x, y: top + (h - top - bottom) / 2 - (L.H * k) / 2 + app.zoom.y };
}
let queued = false;
export function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; render(); }); } }

const checker = (() => {
  const c = canvas(28, 28);
  c.x.fillStyle = '#2B2F39'; c.x.fillRect(0, 0, 28, 28);
  c.x.fillStyle = '#3B404C'; c.x.fillRect(0, 0, 14, 14); c.x.fillRect(14, 14, 14, 14);
  return vx.createPattern(c, 'repeat');
})();

function render() {
  const p = app.now;
  if (app.screen !== 'edit') return;
  const r = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(stage.clientWidth * r), ch = Math.round(stage.clientHeight * r);
  if (view.width !== cw || view.height !== ch) { view.width = cw; view.height = ch; }
  vx.setTransform(1, 0, 0, 1, 0, 0);
  vx.clearRect(0, 0, cw, ch);
  if (!p?.src) return;
  vx.imageSmoothingQuality = 'high';
  const P = place(p), k = P.k * r;
  $('zoom').textContent = `${Math.round(P.k * devicePixelRatio * 100)}%`;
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
    } else paint(vx, p, p.look, k);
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
    vx.strokeStyle = '#D6A44A'; vx.lineWidth = 3 * r;
    vx.beginPath(); vx.moveTo(at + lean / 2, 0); vx.lineTo(at - lean / 2, H); vx.stroke();
  } else result();
  if (app.hole && app.tab === 'erase' && !app.comparing) { vx.globalAlpha = 0.62; vx.drawImage(app.hole.c, 0, 0, W, H); vx.globalAlpha = 1; }
  vx.restore();
  if (app.pointer && (app.tab === 'edges' || app.tab === 'erase') && !p.job && !p.settling) {
    vx.setTransform(1, 0, 0, 1, 0, 0);
    vx.beginPath(); vx.arc(app.pointer.x * r, app.pointer.y * r, brushRadius() * r, 0, 7);
    vx.lineWidth = 3 * r; vx.strokeStyle = 'rgba(11,12,16,.7)'; vx.stroke();
    vx.lineWidth = 1.5 * r; vx.strokeStyle = '#F7F6F2'; vx.stroke();
  }
}
/** The line of the logo sweeps over the photo and leaves the cut-out behind it. */
export function reveal() {
  if (calm.matches) { app.wipe = null; return draw(); }
  const start = performance.now();
  app.wipe = 0;
  const step = (now) => {
    if (app.wipe === null) return;
    const q = clamp((now - start) / 850, 0, 1);
    app.wipe = q < 1 ? (q < 0.5 ? 4 * q ** 3 : 1 - (-2 * q + 2) ** 3 / 2) : null;
    render();
    if (q < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
new ResizeObserver(draw).observe(stage);

// ---- pointer: paint, move, zoom ------------------------------------------
let act = null;
const brushRadius = () => (app.tab === 'erase' ? app.eraseSize : app.brushSize) / 2;
const spot = (e) => { const b = view.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
/** Screen point to photo pixels. */
function toPhoto(s) { const P = place(); return { x: (s.x - P.x) / P.k - P.L.x, y: (s.y - P.y) / P.k - P.L.y, k: P.k }; }

view.addEventListener('pointerdown', (e) => {
  const p = app.now;
  if (!p?.src || act) return;
  view.setPointerCapture(e.pointerId);
  const s = spot(e);
  const pan = { kind: 'pan', s, zoom: { ...app.zoom } };
  if (e.button || app.space || p.job || p.settling) act = pan;
  else if (app.tab === 'edges' && p.alpha) startStroke(s);
  else if (app.tab === 'erase') startHole(s);
  else act = isPhotoView() ? pan : { kind: 'move', s, offset: { ...p.offset } };
});
view.addEventListener('pointermove', (e) => {
  const s = spot(e);
  app.pointer = s;
  if (act?.kind === 'pan') {
    app.zoom.x = act.zoom.x + s.x - act.s.x; app.zoom.y = act.zoom.y + s.y - act.s.y;
  } else if (act?.kind === 'move') {
    const k = place().k;
    app.now.offset = { x: act.offset.x + (s.x - act.s.x) / k, y: act.offset.y + (s.y - act.s.y) / k };
  } else if (act) {
    // Every point the pointer passed, not only the last one: smoother strokes.
    const list = e.getCoalescedEvents().map(spot);
    for (const q of list.length ? list : [s]) (act.kind === 'brush' ? stroke : holeTo)(q);
  }
  draw();
});
/** Finish whatever the pointer was doing. */
export function lift() {
  const was = act;
  act = null;
  if (was?.kind === 'brush') endStroke(was);
  if (was?.kind === 'hole') on.change();
  draw();
}
view.addEventListener('pointerup', lift);
view.addEventListener('pointercancel', lift);
view.addEventListener('pointerleave', () => { app.pointer = null; draw(); });
view.addEventListener('contextmenu', (e) => e.preventDefault());
view.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!app.now?.src) return;
  zoomAt(spot(e), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
  draw();
}, { passive: false });
function zoomAt(s, f) {
  const P = place(), z = app.zoom, next = clamp(z.s * f, 0.5, 24);
  f = next / z.s;
  const nx = s.x - (s.x - P.x) * f, ny = s.y - (s.y - P.y) * f;
  z.s = next;
  const Q = place();
  z.x += nx - Q.x; z.y += ny - Q.y;
}
export const zoomBy = (f) => { if (app.now?.src) { zoomAt({ x: stage.clientWidth / 2, y: stage.clientHeight / 2 }, f); draw(); } };
export const fit = () => { app.zoom = { s: 1, x: 0, y: 0 }; draw(); };
/** Show the brush in the middle of the picture while its size changes. */
export const showBrush = (on) => { app.pointer = on ? { x: stage.clientWidth / 2, y: stage.clientHeight / 2 } : null; draw(); };

// ---- touch up: erase and bring back --------------------------------------
function startStroke(s) {
  act = { kind: 'brush', last: toPhoto(s), before: app.now.alpha.slice(), area: null, keep: app.brush === 'keep' };
  dab(act.last);
}
function stroke(s) {
  const q = toPhoto(s), a = act.last, r = brushRadius() / q.k;
  const n = Math.max(1, Math.ceil(Math.hypot(q.x - a.x, q.y - a.y) / Math.max(1, r * 0.25)));
  for (let i = 1; i <= n; i++) dab({ x: a.x + ((q.x - a.x) * i) / n, y: a.y + ((q.y - a.y) * i) / n, k: q.k });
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
function endStroke({ before: whole, area: b }) {
  const p = app.now;
  if (!b) return;
  flush();
  const before = readBox(whole, p.w, b), after = readBox(p.alpha, p.w, b);
  p.remember({
    bytes: before.length * 2,
    go(back) { writeBox(p.alpha, p.w, b, back ? before : after); p.patchCut(b); p.shape(); },
  });
  p.shape(); p.blurred = null;
  on.touched(p);
}

// ---- the paint that marks what to erase ----------------------------------
function startHole(s) {
  const p = app.now, before = app.hole;
  const k = Math.min(1, 1200 / Math.max(p.w, p.h));
  const c = canvas(p.w * k, p.h * k, true);
  if (before) c.x.drawImage(before.c, 0, 0);
  c.x.lineCap = c.x.lineJoin = 'round';
  c.x.strokeStyle = c.x.fillStyle = '#D6A44A';
  app.hole = { c, k };
  act = { kind: 'hole', last: toPhoto(s) };
  c.x.beginPath(); c.x.arc(act.last.x * k, act.last.y * k, (brushRadius() / act.last.k) * k, 0, 7); c.x.fill();
}
function holeTo(s) {
  const { c, k } = app.hole, q = toPhoto(s);
  c.x.lineWidth = (brushRadius() / q.k) * k * 2;
  c.x.beginPath(); c.x.moveTo(act.last.x * k, act.last.y * k); c.x.lineTo(q.x * k, q.y * k); c.x.stroke();
  act.last = q;
}
