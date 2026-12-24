// One photo and what was done to it, plus how it is laid out and painted.
import * as img from './imaging.js';
import { colourAside } from './colour.js';

// The browser engine rounds memory to 2, 4, 8, 16 or 32 GB.
const GB = navigator.deviceMemory || 8;
export const MAX_PIXELS = GB >= 8 ? 50e6 : GB >= 4 ? 30e6 : 16e6;
/** Pixels of open photos kept ready besides the one on screen. */
export const SPARE_PIXELS = GB >= 16 ? 100e6 : GB >= 8 ? 50e6 : 0;
const UNDO_BYTES = GB >= 8 ? 600e6 : 200e6;
const VIEW = 1600, THUMB = 220;

export function canvas(w, h, read = false) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const x = c.getContext('2d', read ? { willReadFrequently: true } : undefined);
  if (!x) throw new Error('memory');
  x.imageSmoothingQuality = 'high';
  c.x = x;
  return c;
}
export const free = (c) => { if (c) { c.width = c.height = 0; } };

export async function decode(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* some formats only open as <img> */ }
  // iPhone photos (HEIC): the engine can't read them, but macOS itself can.
  if (/\.hei[cf]$/i.test(blob.name || '')) {
    const jpeg = await window.desktop.heic(blob);
    if (jpeg) return createImageBitmap(new Blob([jpeg]));
  }
  const url = URL.createObjectURL(blob);
  try {
    const i = new Image();
    i.src = url;
    await i.decode();
    if (!i.naturalWidth) throw new Error('size');
    return i;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

const gz = async (u8, way) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(way)).arrayBuffer());

let count = 0;
export class Photo {
  constructor(file, look) {
    this.id = ++count;
    this.file = file;
    this.fileName = file.name || 'photo.png';
    this.name = this.fileName.replace(/\.[^.]+$/, '') || 'photo';
    this.look = look;
    this.state = 'new'; // new, cutting, done, stuck or bad
    this.offset = { x: 0, y: 0 };
    this.past = [];
    this.future = [];
  }

  /** Bring the pixels into memory (again). */
  open() {
    this.opening ||= this.#open().finally(() => { this.opening = null; });
    return this.opening;
  }
  async #open() {
    await this.resting;
    if (this.src) return;
    if (this.stored) {
      const b = await decode(this.stored.photo);
      this.#take(b, this.stored.w, this.stored.h);
      b.close?.();
      const alpha = this.stored.alpha;
      this.stored = null;
      if (alpha) await this.setAlpha(new Uint8ClampedArray((await gz(alpha, new DecompressionStream('gzip'))).buffer));
      return;
    }
    const b = await decode(this.file);
    const bw = b.width || b.naturalWidth, bh = b.height || b.naturalHeight;
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / (bw * bh)));
    this.#take(b, Math.max(1, Math.round(bw * k)), Math.max(1, Math.round(bh * k)));
    b.close?.();
    this.shrunk = k < 1;
  }
  #take(b, w, h) {
    this.src = canvas(w, h, true);
    // See-through pictures get white behind them, as in any photo viewer.
    this.src.x.fillStyle = '#FFFFFF';
    this.src.x.fillRect(0, 0, w, h);
    this.src.x.drawImage(b, 0, 0, w, h);
    this.w = w; this.h = h;
    this.refreshSrc();
  }
  /** Leave memory, keeping the work in compact form. */
  rest() {
    this.resting ||= this.#rest().finally(() => { this.resting = null; });
    return this.resting;
  }
  async #rest() {
    await this.opening;
    await this.settling;
    if (!this.src) return;
    const photo = this.edited ? await new Promise((r) => this.src.toBlob(r, 'image/png')) : this.file;
    if (!photo) return; // no memory to pack it: it stays open
    const alpha = this.alpha ? await gz(this.alpha, new CompressionStream('gzip')) : null;
    this.stored = { photo, alpha, w: this.w, h: this.h };
    this.past = []; this.future = [];
    for (const k of ['src', 'srcSmall', 'cut', 'cutSmall']) { free(this[k]); this[k] = null; }
    this.alpha = this.maps = this.blurred = null;
  }

  // ---- pixels ----
  pixels(b = { x: 0, y: 0, w: this.w, h: this.h }) { return this.src.x.getImageData(b.x, b.y, b.w, b.h); }

  refreshSrc() {
    const k = Math.min(1, VIEW / Math.max(this.w, this.h));
    free(this.srcSmall);
    this.srcSmall = canvas(this.w * k, this.h * k);
    this.srcSmall.x.drawImage(this.src, 0, 0, this.srcSmall.width, this.srcSmall.height);
    this.blurred = null;
    this.thumb = thumbnail(this.thumb, this.srcSmall);
  }
  /** Give the photo a mask. The cut-out is ready when the promise is kept; until
   *  then `settling` says that the photo is not to be edited. */
  setAlpha(alpha) {
    const mine = this.settling = this.#settle(alpha).finally(() => { if (this.settling === mine) this.settling = null; });
    return mine;
  }
  async #settle(alpha) {
    const { w, h } = this;
    const { px, maps, small } = await colourAside(this.pixels().data, alpha, w, h);
    if (this.gone || !this.src) return;
    this.alpha = alpha;
    this.maps = maps;
    if (!this.cut || this.cut.width !== w || this.cut.height !== h) { free(this.cut); this.cut = canvas(w, h, true); }
    this.cut.x.putImageData(new ImageData(px, w, h), 0, 0);
    const k = Math.min(1, VIEW / Math.max(this.w, this.h));
    free(this.cutSmall);
    this.cutSmall = canvas(this.w * k, this.h * k);
    this.cutSmall.x.drawImage(this.cut, 0, 0, this.cutSmall.width, this.cutSmall.height);
    this.shape(small);
    this.blurred = null;
    this.thumbNow();
  }
  /** The small picture for the strip of photos. */
  thumbNow() { if (this.cutSmall) this.thumbCut = thumbnail(this.thumbCut, this.cutSmall); }
  /** Repaint part of the cut-out after the mask changed there. */
  patchCut(b) {
    const px = this.pixels(b);
    img.cutPixels(px.data, px.data, this.alpha, this.maps, this.w, this.h, b);
    this.cut.x.putImageData(px, b.x, b.y);
    const s = this.cutSmall, k = s.width / this.w, l = s.height / this.h;
    const x0 = Math.floor(b.x * k), y0 = Math.floor(b.y * l), x1 = Math.ceil((b.x + b.w) * k), y1 = Math.ceil((b.y + b.h) * l);
    s.x.clearRect(x0, y0, x1 - x0, y1 - y0);
    s.x.save(); s.x.beginPath(); s.x.rect(x0, y0, x1 - x0, y1 - y0); s.x.clip();
    s.x.drawImage(this.cut, 0, 0, s.width, s.height);
    s.x.restore();
  }
  /** Where the subject is, and its small silhouette for shadows. */
  shape(small) {
    const k = Math.min(1, 256 / Math.max(this.w, this.h));
    const w = Math.max(2, Math.round(this.w * k)), h = Math.max(2, Math.round(this.h * k));
    const a = small?.a || img.resample(this.alpha, this.w, this.h, 1, w, h);
    const b = img.subjectBox(a, w, h, 60);
    this.box = b
      ? { x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k }
      : { x: 0, y: 0, w: this.w, h: this.h };
    this.box.w = Math.min(this.box.w, this.w - this.box.x); this.box.h = Math.min(this.box.h, this.h - this.box.y);
    // Silhouette with room around it for the blur to fade out.
    const pad = 40, sw = w + pad * 2, sh = h + pad * 2;
    const flat = new Float32Array(sw * sh);
    for (let y = 0; y < h; y++) flat.set(a.subarray(y * w, y * w + w), (y + pad) * sw + pad);
    const make = (r) => {
      const m = img.softBlur(flat, sw, sh, r);
      const c = canvas(sw, sh), d = c.x.createImageData(sw, sh);
      for (let i = 0; i < m.length; i++) d.data[i * 4 + 3] = m[i];
      c.x.putImageData(d, 0, 0);
      return c;
    };
    const unit = Math.max(this.box.w, this.box.h) * k;
    this.shade = { soft: make(clampR(unit / 34)), floor: make(clampR(unit / 60)), pad, k };
  }
  /** The background alone, blurred, with the subject's colours kept out of it. */
  blurBackground(amount) {
    if (this.blurred?.amount === amount) return this.blurred.c;
    const k = Math.min(1, 420 / Math.max(this.w, this.h));
    const w = Math.max(2, Math.round(this.w * k)), h = Math.max(2, Math.round(this.h * k)), n = w * h;
    const s = this.srcSmall, px = canvas(w, h, true);
    px.x.drawImage(s, 0, 0, w, h);
    const d = px.x.getImageData(0, 0, w, h);
    const a = img.resample(this.alpha, this.w, this.h, 1, w, h);
    const keep = new Float32Array(n);
    for (let i = 0; i < n; i++) keep[i] = a[i] < 6 ? 1 : 0;
    const wide = Math.round(Math.max(w, h) / 4), r = Math.max(1, Math.round(Math.max(w, h) / 260 * amount * 1.6));
    const kWide = img.boxMean(img.boxMean(keep, w, h, wide), w, h, wide);
    const kNear = img.softBlur(keep, w, h, r);
    const one = new Float32Array(n);
    for (let c = 0; c < 3; c++) {
      let all = 0, m = 0;
      for (let i = 0; i < n; i++) { one[i] = d.data[i * 4 + c] * keep[i]; if (keep[i]) { all += one[i]; m++; } }
      const mean = m ? all / m : 128;
      const far = img.boxMean(img.boxMean(one, w, h, wide), w, h, wide);
      const near = img.softBlur(one, w, h, r);
      for (let i = 0; i < n; i++) {
        const f = (far[i] + mean * 0.002) / (kWide[i] + 0.002);
        d.data[i * 4 + c] = (near[i] + f * 0.05) / (kNear[i] + 0.05);
      }
    }
    for (let i = 0; i < n; i++) d.data[i * 4 + 3] = 255;
    px.x.putImageData(d, 0, 0);
    this.blurred = { amount, c: px };
    return px;
  }

  // ---- undo ----
  remember(step) {
    this.past.push(step);
    this.future = [];
    let bytes = 0;
    for (let i = this.past.length - 1; i >= 0; i--) {
      bytes += this.past[i].bytes;
      if (bytes > UNDO_BYTES && i < this.past.length - 1) { this.past.splice(0, i + 1); break; }
    }
  }
  travel(back) {
    const step = (back ? this.past : this.future).pop();
    if (!step) return null;
    step.done = step.go(back);
    (back ? this.future : this.past).push(step);
    return step;
  }
}
function thumbnail(c, from) {
  const k = Math.min(1, THUMB / Math.min(from.width, from.height));
  c ||= canvas(1, 1);
  c.width = Math.max(1, Math.round(from.width * k)); c.height = Math.max(1, Math.round(from.height * k));
  c.x.imageSmoothingQuality = 'high';
  c.x.drawImage(from, 0, 0, c.width, c.height);
  return c;
}
const clampR = (v) => Math.max(1, Math.round(v));

export function readBox(alpha, w, b) {
  const o = new Uint8ClampedArray(b.w * b.h);
  for (let y = 0; y < b.h; y++) o.set(alpha.subarray((y + b.y) * w + b.x, (y + b.y) * w + b.x + b.w), y * b.w);
  return o;
}
export function writeBox(alpha, w, b, part) {
  for (let y = 0; y < b.h; y++) alpha.set(part.subarray(y * b.w, y * b.w + b.w), (y + b.y) * w + b.x);
}

// ---- layout -------------------------------------------------------------
export const FRAMES = [
  { id: 'original', name: 'szOriginal' },
  { id: 'trim', name: 'szTrim' },
  { id: 'square', name: 'szSquare', a: 1, note: '1:1' },
  { id: 'portrait', name: 'szPortrait', a: 4 / 5, note: '4:5' },
  { id: 'story', name: 'szStory', a: 9 / 16, note: '9:16' },
  { id: 'wide', name: 'szWide', a: 16 / 9, note: '16:9' },
  { id: 'passport', name: 'szPassport', a: 35 / 45, note: '35×45 mm' },
  { id: 'visa', name: 'szVisa', a: 1, note: '2×2 in' },
];
/** Size of the finished picture, and where the photo sits in it, in photo pixels. */
export function layout(p, look = p.look) {
  const f = FRAMES.find((x) => x.id === look.frame) || FRAMES[0];
  const o = p.offset;
  if (f.id === 'original' || !p.alpha) return { W: p.w, H: p.h, x: o.x, y: o.y };
  const b = p.box, m = look.margin / 100;
  let W, H;
  if (f.a) {
    H = Math.max(b.h / (1 - 2 * m), b.w / (1 - 2 * m) / f.a);
    W = H * f.a;
  } else {
    const pad = Math.max(b.w, b.h) * m;
    W = b.w + pad * 2; H = b.h + pad * 2;
  }
  // A subject cut off by the photo's lower edge stays on the lower edge.
  const grounded = f.a && b.y + b.h > p.h - Math.max(3, p.h * 0.006);
  return { W, H, x: (W - b.w) / 2 - b.x + o.x, y: (grounded ? H - b.h : (H - b.h) / 2) - b.y + o.y };
}

/** Paint the finished picture at `k` output pixels per photo pixel. */
export function paint(x, p, look, k, { full = false } = {}) {
  const L = layout(p, look), W = L.W * k, H = L.H * k, bg = look.bg;
  if (bg.kind === 'colour') { x.fillStyle = bg.value; x.fillRect(0, 0, W, H); }
  if (bg.kind === 'gradient') {
    // Same 12 degree lean as the logo.
    const dx = Math.tan((12 * Math.PI) / 180) * H, g = x.createLinearGradient(W / 2 + dx / 2, 0, W / 2 - dx / 2, H);
    g.addColorStop(0, bg.value[0]); g.addColorStop(1, bg.value[1]);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  if (bg.kind === 'image' && look.image) cover(x, look.image, W, H);
  if (bg.kind === 'blur') {
    const c = p.blurBackground(look.blur);
    if (look.frame === 'original') x.drawImage(c, 0, 0, W, H);
    else cover(x, c, W, H);
  }
  if (look.shadow !== 'none' && p.shade) {
    const s = p.shade[look.shadow], pad = p.shade.pad, u = k / p.shade.k;
    const b = p.box, unit = Math.max(b.w, b.h) * k;
    x.save();
    if (look.shadow === 'soft') {
      x.globalAlpha = 0.42;
      x.drawImage(s, L.x * k - pad * u, L.y * k - pad * u + unit * 0.028, s.width * u, s.height * u);
    } else {
      // The silhouette, laid flat on the ground under the subject.
      const flat = 0.13, foot = (L.y + b.y + b.h) * k;
      x.globalAlpha = 0.6;
      x.translate(0, foot);
      x.scale(1, flat);
      x.drawImage(s, L.x * k - pad * u, -(b.y + b.h) * k - pad * u + b.h * k * 0.42, s.width * u, s.height * u);
    }
    x.restore();
  }
  const small = p.cutSmall, useSmall = !full && k <= small.width / p.w * 1.02;
  x.drawImage(useSmall ? small : p.cut, L.x * k, L.y * k, p.w * k, p.h * k);
}
function cover(x, c, W, H) {
  const cw = c.width, ch = c.height, s = Math.max(W / cw, H / ch);
  x.drawImage(c, (W - cw * s) / 2, (H - ch * s) / 2, cw * s, ch * s);
}
