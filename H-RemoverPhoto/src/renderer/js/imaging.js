// Pixel work for H! RemoverPhoto. Plain functions on typed arrays: no DOM, so
// the same code runs in the page, in the worker and in the tests.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const u8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : (v + 0.5) | 0);

// ---- Resampling ---------------------------------------------------------
// Triangle filter that widens when shrinking, the same as Pillow's BILINEAR,
// which is what the models were checked with.
function weights(from0, from1, size, out) {
  const scale = (from1 - from0) / out;
  const support = Math.max(1, scale);
  const max = Math.ceil(support) * 2 + 1;
  const start = new Int32Array(out);
  const count = new Int32Array(out);
  const w = new Float32Array(out * max);
  for (let i = 0; i < out; i++) {
    const c = from0 + (i + 0.5) * scale;
    const lo = Math.max(0, Math.floor(c - support + 0.5));
    const hi = Math.min(size, Math.floor(c + support + 0.5));
    let sum = 0;
    for (let j = lo; j < hi; j++) {
      const v = Math.max(0, 1 - Math.abs((j + 0.5 - c) / support));
      w[i * max + j - lo] = v;
      sum += v;
    }
    if (sum > 0) for (let j = 0; j < hi - lo; j++) w[i * max + j] /= sum;
    start[i] = lo;
    count[i] = hi - lo;
  }
  return { start, count, w, max };
}

/** Resize `src` (w x h, `ch` channels per pixel) to a Float32Array of
 *  outW x outH x `use` channels, from the box {x, y, w, h} of the source. */
export function resample(src, w, h, ch, outW, outH, box = { x: 0, y: 0, w, h }, use = ch) {
  const X = weights(box.x, box.x + box.w, w, outW);
  const Y = weights(box.y, box.y + box.h, h, outH);
  const y0 = Y.start[0];
  let y1 = 0;
  for (let i = 0; i < outH; i++) y1 = Math.max(y1, Y.start[i] + Y.count[i]);
  const rows = y1 - y0;
  const tmp = new Float32Array(rows * outW * use);
  for (let y = 0; y < rows; y++) {
    const line = (y + y0) * w * ch;
    for (let x = 0; x < outW; x++) {
      const s = X.start[x], n = X.count[x], k = x * X.max, o = (y * outW + x) * use;
      for (let c = 0; c < use; c++) {
        let v = 0;
        for (let j = 0; j < n; j++) v += src[line + (s + j) * ch + c] * X.w[k + j];
        tmp[o + c] = v;
      }
    }
  }
  const out = new Float32Array(outW * outH * use);
  const stride = outW * use;
  for (let y = 0; y < outH; y++) {
    const s = Y.start[y] - y0, n = Y.count[y], k = y * Y.max, o = y * stride;
    for (let j = 0; j < n; j++) {
      const f = Y.w[k + j];
      if (!f) continue;
      const r = (s + j) * stride;
      for (let i = 0; i < stride; i++) out[o + i] += tmp[r + i] * f;
    }
  }
  return out;
}

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
/** RGBA box -> normalised NCHW tensor data for the cut-out model. */
export function cutTensor(rgba, w, h, size, box) {
  const f = resample(rgba, w, h, 4, size, size, box, 3);
  const n = size * size;
  const t = new Float32Array(n * 3);
  for (let c = 0; c < 3; c++) {
    const a = 1 / 255 / STD[c], b = MEAN[c] / STD[c];
    for (let i = 0; i < n; i++) t[c * n + i] = f[i * 3 + c] * a - b;
  }
  return t;
}
export function sigmoid(a) {
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = 1 / (1 + Math.exp(-a[i]));
  return o;
}

// ---- Blurs --------------------------------------------------------------
/** Mean over a (2r+1) square, window shortened at the borders. */
let scratch = new Float32Array(0);
export function boxMean(src, w, h, r, out = new Float32Array(w * h)) {
  // One shared work buffer: the mask step calls this dozens of times.
  if (scratch.length < w * h) scratch = new Float32Array(w * h);
  const tmp = scratch;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let x = 0; x < Math.min(r, w); x++) s += src[o + x];
    for (let x = 0; x < w; x++) {
      if (x + r < w) s += src[o + x + r];
      if (x - r - 1 >= 0) s -= src[o + x - r - 1];
      tmp[o + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
    }
  }
  const sum = new Float64Array(w);
  for (let y = 0; y < Math.min(r, h); y++) for (let x = 0; x < w; x++) sum[x] += tmp[y * w + x];
  for (let y = 0; y < h; y++) {
    const add = y + r < h ? (y + r) * w : -1;
    const sub = y - r - 1 >= 0 ? (y - r - 1) * w : -1;
    const n = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1;
    for (let x = 0; x < w; x++) {
      if (add >= 0) sum[x] += tmp[add + x];
      if (sub >= 0) sum[x] -= tmp[sub + x];
      out[y * w + x] = sum[x] / n;
    }
  }
  return out;
}
/** Close to a Gaussian: the box mean three times. */
export function softBlur(a, w, h, r) {
  if (r < 1) return a;
  const o = boxMean(a, w, h, r);
  return boxMean(boxMean(o, w, h, r, o), w, h, r, o);
}

// ---- Mask ---------------------------------------------------------------
/** Box around everything above `t`, ignoring rows and columns with only specks. */
export function subjectBox(a, w, h, t = 0.5) {
  const col = new Int32Array(w), row = new Int32Array(h);
  let total = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] > t) { col[x]++; row[y]++; total++; }
  if (!total) return null;
  const minCol = Math.max(1, h * 0.006), minRow = Math.max(1, w * 0.006);
  let x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1;
  while (x0 < w && col[x0] < minCol) x0++;
  while (x1 > x0 && col[x1] < minCol) x1--;
  while (y0 < h && row[y0] < minRow) y0++;
  while (y1 > y0 && row[y1] < minRow) y1--;
  if (x0 >= x1 || y0 >= y1) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Colour guided filter: a soft mask learns the edges of the photo.
 *  g = RGB floats 0..1 (interleaved), p = mask. Returns the four smooth
 *  coefficient maps, so they can be applied at any size. */
export function guidedCoefficients(g, p, w, h, r, eps) {
  const n = w * h;
  const f32 = () => new Float32Array(n);
  const R = f32(), G = f32(), B = f32(), t = f32();
  for (let i = 0; i < n; i++) { R[i] = g[i * 3]; G[i] = g[i * 3 + 1]; B[i] = g[i * 3 + 2]; }
  const times = (a, b) => { for (let i = 0; i < n; i++) t[i] = a[i] * b[i]; return boxMean(t, w, h, r); };
  const mR = boxMean(R, w, h, r), mG = boxMean(G, w, h, r), mB = boxMean(B, w, h, r), mP = boxMean(p, w, h, r);
  const cR = times(R, p), cG = times(G, p), cB = times(B, p);
  const RR = times(R, R), RG = times(R, G), RB = times(R, B), GG = times(G, G), GB = times(G, B), BB = times(B, B);
  // The answers take over buffers that are no longer needed.
  const aR = R, aG = G, aB = B, b = t;
  for (let i = 0; i < n; i++) {
    const rr = RR[i] - mR[i] * mR[i] + eps, rg = RG[i] - mR[i] * mG[i], rb = RB[i] - mR[i] * mB[i];
    const gg = GG[i] - mG[i] * mG[i] + eps, gb = GB[i] - mG[i] * mB[i], bb = BB[i] - mB[i] * mB[i] + eps;
    const x = cR[i] - mR[i] * mP[i], y = cG[i] - mG[i] * mP[i], z = cB[i] - mB[i] * mP[i];
    const A = gg * bb - gb * gb, D = rb * gb - rg * bb, E = rg * gb - rb * gg;
    const F = rr * bb - rb * rb, H = rg * rb - rr * gb, K = rr * gg - rg * rg;
    const det = 1 / (rr * A + rg * D + rb * E);
    const ar = (A * x + D * y + E * z) * det, ag = (D * x + F * y + H * z) * det, ab = (E * x + H * y + K * z) * det;
    aR[i] = ar; aG[i] = ag; aB[i] = ab;
    b[i] = mP[i] - ar * mR[i] - ag * mG[i] - ab * mB[i];
  }
  return [boxMean(aR, w, h, r, aR), boxMean(aG, w, h, r, aG), boxMean(aB, w, h, r, aB), boxMean(b, w, h, r, b)];
}

// Bilinear lookup table for one axis: index and fraction for each output pixel.
function axis(out, size, from = 0, span = out) {
  const i0 = new Int32Array(out), f = new Float32Array(out);
  for (let i = 0; i < out; i++) {
    const p = clamp(((i + 0.5 - from) / span) * size - 0.5, 0, size - 1);
    i0[i] = Math.min(size - 2, p | 0);
    if (size < 2) i0[i] = 0;
    f[i] = size < 2 ? 0 : p - i0[i];
  }
  return { i0, f };
}

/** Turn the model's small mask into a full-size 8-bit alpha that follows the
 *  photo's own edges. `box` is the part of the photo the mask covers. */
export function growMask(rgba, w, h, small, size, box, alpha = new Uint8ClampedArray(w * h)) {
  const work = Math.min(1024, Math.max(box.w, box.h));
  const k = work / Math.max(box.w, box.h);
  const gw = Math.max(8, Math.round(box.w * k)), gh = Math.max(8, Math.round(box.h * k));
  const guide = resample(rgba, w, h, 4, gw, gh, box, 3);
  for (let i = 0; i < guide.length; i++) guide[i] /= 255;
  const p = resample(small, size, size, 1, gw, gh);
  const r = Math.max(2, Math.round(Math.max(gw, gh) / 170));
  const [aR, aG, aB, b] = guidedCoefficients(guide, p, gw, gh, r, 1e-4);
  // Only the band around the edge is touched: sure pixels stay sure.
  const unsure = new Float32Array(gw * gh);
  for (let i = 0; i < unsure.length; i++) unsure[i] = p[i] > 0.02 && p[i] < 0.98 ? 1 : 0;
  const band = boxMean(unsure, gw, gh, Math.max(1, r >> 1));
  const X = axis(box.w, gw), Y = axis(box.h, gh);
  for (let y = 0; y < box.h; y++) {
    const j = Y.i0[y] * gw, fy = Y.f[y];
    let o = (y + box.y) * w + box.x, s = o * 4;
    for (let x = 0; x < box.w; x++, o++, s += 4) {
      const i = j + X.i0[x], fx = X.f[x];
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const at = (m) => m[i] * w00 + m[i + 1] * w10 + m[i + gw] * w01 + m[i + gw + 1] * w11;
      const base = at(p);
      let v = base;
      const m = at(band);
      if (m > 0) {
        const q = (at(aR) * rgba[s] + at(aG) * rgba[s + 1] + at(aB) * rgba[s + 2]) / 255 + at(b);
        const t = Math.min(1, m * 3);
        v = base + (q - base) * t;
      }
      alpha[o] = (v - 0.03) * (255 / 0.94);
    }
  }
  return alpha;
}

/** Whole job: photo in, full-size alpha out. `infer(tensor)` runs the model. */
export async function cutOut(rgba, w, h, size, infer, step = () => {}) {
  const whole = { x: 0, y: 0, w, h };
  const first = sigmoid(await infer(cutTensor(rgba, w, h, size, whole)));
  step(1);
  const b = subjectBox(first, size, size);
  let alpha = growMask(rgba, w, h, first, size, whole);
  if (!b) return { alpha, found: false };
  // A small subject gets a second look, close up.
  const sx = w / size, sy = h / size;
  const pad = 0.12 * Math.max(b.w * sx, b.h * sy);
  const x0 = Math.max(0, Math.floor(b.x * sx - pad)), y0 = Math.max(0, Math.floor(b.y * sy - pad));
  const x1 = Math.min(w, Math.ceil((b.x + b.w) * sx + pad)), y1 = Math.min(h, Math.ceil((b.y + b.h) * sy + pad));
  const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  if (box.w * box.h < 0.6 * w * h && Math.min(box.w, box.h) >= 32) {
    step(0.5);
    const near = sigmoid(await infer(cutTensor(rgba, w, h, size, box)));
    const far = resample(first, size, size, 1, size, size, { x: box.x / sx, y: box.y / sy, w: box.w / sx, h: box.h / sy });
    let both = 0, any = 0;
    for (let i = 0; i < near.length; i++) {
      const a = near[i] > 0.5, c = far[i] > 0.5;
      if (a && c) both++;
      if (a || c) any++;
    }
    if (any && both / any > 0.7) {
      const close = growMask(rgba, w, h, near, size, box, new Uint8ClampedArray(w * h));
      // Fade between the two looks near the box border, except on the photo's own border.
      const f = Math.max(1, pad * 0.5);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const d = Math.min(
            x0 ? x - x0 : 1e9, y0 ? y - y0 : 1e9, x1 < w ? x1 - 1 - x : 1e9, y1 < h ? y1 - 1 - y : 1e9);
          if (d <= 0) continue;
          const t = Math.min(1, d / f);
          alpha[i] = alpha[i] + (close[i] - alpha[i]) * t;
        }
      }
    }
    step(1);
  }
  return { alpha, found: true };
}

// ---- Clean edge colours -------------------------------------------------
/** Small maps of the subject's and the background's own colours, used to take
 *  the old background's colour out of hair and soft edges. */
export function colourMaps(rgba, alpha, w, h) {
  const k = Math.min(1, 512 / Math.max(w, h));
  const mw = Math.max(2, Math.round(w * k)), mh = Math.max(2, Math.round(h * k));
  const c = resample(rgba, w, h, 4, mw, mh, undefined, 3);
  const a = resample(alpha, w, h, 1, mw, mh);
  const n = mw * mh;
  for (let i = 0; i < n; i++) a[i] /= 255;
  const one = new Float32Array(n), two = new Float32Array(n);
  const pass = (F, B, r, keep = 0) => {
    const outF = new Float32Array(n * 3), outB = new Float32Array(n * 3);
    const sa = boxMean(a, mw, mh, r);
    for (let ch = 0; ch < 3; ch++) {
      for (let i = 0; i < n; i++) { one[i] = F[i * 3 + ch] * a[i]; two[i] = B[i * 3 + ch] * (1 - a[i]); }
      const f = boxMean(one, mw, mh, r), g = boxMean(two, mw, mh, r);
      for (let i = 0; i < n; i++) {
        const bf = f[i] / (sa[i] + 1e-5), bb = (g[i] + keep * B[i * 3 + ch]) / (1 - sa[i] + keep + 1e-5);
        outF[i * 3 + ch] = clamp(bf + a[i] * (c[i * 3 + ch] - a[i] * bf - (1 - a[i]) * bb), 0, 255);
        outB[i * 3 + ch] = clamp(bb, 0, 255);
      }
    }
    return [outF, outB];
  };
  const r = Math.max(2, Math.round(Math.max(mw, mh) / 11));
  let [F, B] = pass(c, c, r);
  // The close look keeps the wide look's background where it sees none itself.
  [F, B] = pass(F, B, Math.max(1, Math.round(r / 12)), 1e-3);
  // Colour of the subject's sure inside near each edge, and how near the edge is.
  const inside = boxMean(a, mw, mh, 2);
  for (let i = 0; i < n; i++) one[i] = 1 - a[i];
  const edge = boxMean(one, mw, mh, Math.max(2, Math.round(Math.max(mw, mh) / 60)));
  for (let i = 0; i < n; i++) {
    edge[i] = Math.min(1, edge[i] * 5);
    // Right at the edge the subject itself may already carry the tint.
    inside[i] = clamp((inside[i] - 0.97) / 0.03, 0, 1) * (1.03 - edge[i]) + 1e-6;
  }
  // Its tint, kept apart for four levels of brightness: light hair must learn
  // from light hair, not from the dark neck beside it. Three numbers a level:
  // weight, red minus brightness, blue minus brightness.
  const big = Math.max(mw, mh), tints = new Float32Array(n * 12);
  const level = new Float32Array(n);
  for (let i = 0; i < n; i++) level[i] = 0.299 * c[i * 3] + 0.587 * c[i * 3 + 1] + 0.114 * c[i * 3 + 2];
  for (let v = 0; v < 4; v++) {
    for (let m = 0; m < 3; m++) {
      for (let i = 0; i < n; i++) {
        const f = inside[i] * Math.max(0, 1 - Math.abs(clamp(level[i], 32, 224) - 32 - 64 * v) / 64);
        one[i] = m === 0 ? f : f * (c[i * 3 + (m === 1 ? 0 : 2)] - level[i]);
      }
      const close = boxMean(boxMean(one, mw, mh, Math.max(3, Math.round(big / 64)), two), mw, mh, Math.max(3, Math.round(big / 64)));
      const far = boxMean(boxMean(one, mw, mh, Math.round(big / 20), two), mw, mh, Math.round(big / 20));
      for (let i = 0; i < n; i++) tints[i * 12 + v * 3 + m] = close[i] + far[i] * 0.05;
    }
  }
  return { F, B, tints, edge, w: mw, h: mh };
}

const luma = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
/** Take the old background's tint out of colour `p`, keeping its brightness.
 *  `b` is the background's colour nearby, `k` how near the edge is; `tints`
 *  at `j` hold what the subject looks like just inside. Only a tint that leads
 *  from the subject to the background goes: a green leaf on a green field, or
 *  a blue sleeve, stays as it is. */
function cleanSpill(p, b, k, tints, j) {
  const lp = luma(p), lb = luma(b);
  const v = (clamp(lp, 32, 223.9) - 32) / 64, lo = v | 0, f = v - lo;
  let w = 0, sr = 0, sb = 0;
  for (let n = 0; n < 4; n++) {
    const t = (n === lo ? 1 - f : n === lo + 1 ? f : 0) + 0.02, o = j * 12 + n * 3;
    w += tints[o] * t; sr += tints[o + 1] * t; sb += tints[o + 2] * t;
  }
  sr /= w; sb /= w;
  const sg = -(0.299 * sr + 0.114 * sb) / 0.587;
  const d0 = b[0] - lb - sr, d1 = b[1] - lb - sg, d2 = b[2] - lb - sb;
  const dd = d0 * d0 + d1 * d1 + d2 * d2;
  const cc = (b[0] - lb) ** 2 + (b[1] - lb) ** 2 + (b[2] - lb) ** 2;
  if (dd < 100 || cc < 64) return; // same colours, or a grey background: no tint to take out
  const e0 = p[0] - lp - sr, e1 = p[1] - lp - sg, e2 = p[2] - lp - sb;
  const along = (e0 * d0 + e1 * d1 + e2 * d2) / dd;
  if (along <= 0) return;
  const off = Math.sqrt(Math.max(0, e0 * e0 + e1 * e1 + e2 * e2 - along * along * dd) / dd);
  const m = Math.min(1, along) * clamp((Math.sqrt(dd) - 10) / 20, 0, 1) * clamp(1.6 - off * 1.6, 0, 1)
    * clamp((Math.sqrt(cc) - 8) / 16, 0, 1) * clamp(w * 12 - 0.2, 0, 1) * k; // little to learn from: hands off
  // Never more colourful than it was: black hair over a red dress stays black.
  const o0 = p[0] - lp, o1 = p[1] - lp, o2 = p[2] - lp;
  const n0 = o0 - d0 * m, n1 = o1 - d1 * m, n2 = o2 - d2 * m;
  const less = Math.min(1, Math.sqrt((o0 * o0 + o1 * o1 + o2 * o2 + 1) / (n0 * n0 + n1 * n1 + n2 * n2 + 1)));
  p[0] = lp + n0 * less; p[1] = lp + n1 * less; p[2] = lp + n2 * less;
}

/** Write the cut-out pixels of a region into `out` (RGBA, region-sized).
 *  `src` is the region's own RGBA; `alpha` is full-size. */
export function cutPixels(out, src, alpha, maps, w, h, box = { x: 0, y: 0, w, h }) {
  const { F, B, tints, edge, w: mw, h: mh } = maps;
  const p = [0, 0, 0], q = [0, 0, 0];
  const X = axis(w, mw), Y = axis(h, mh);
  for (let y = 0; y < box.h; y++) {
    const yy = y + box.y, j = Y.i0[yy] * mw, fy = Y.f[yy];
    let a = yy * w + box.x, o = y * box.w * 4;
    for (let x = 0; x < box.w; x++, a++, o += 4) {
      const al = alpha[a];
      out[o + 3] = al;
      if (al === 0) { out[o] = out[o + 1] = out[o + 2] = 0; continue; }
      const xx = x + box.x, i = j + X.i0[xx], fx = X.f[xx], t = al / 255;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const k = edge[i] * w00 + edge[i + 1] * w10 + edge[i + mw] * w01 + edge[i + mw + 1] * w11;
      if (al === 255 && k < 0.004) { out[o] = src[o]; out[o + 1] = src[o + 1]; out[o + 2] = src[o + 2]; continue; }
      const at = (m, c) => m[i * 3 + c] * w00 + m[i * 3 + 3 + c] * w10 + m[(i + mw) * 3 + c] * w01 + m[(i + mw) * 3 + 3 + c] * w11;
      for (let c = 0; c < 3; c++) {
        q[c] = at(B, c);
        const f = at(F, c);
        p[c] = clamp(f + t * (src[o + c] - t * f - (1 - t) * q[c]), 0, 255);
      }
      cleanSpill(p, q, k, tints, (fy > 0.5 ? i + mw : i) + (fx > 0.5 ? 1 : 0));
      out[o] = u8(p[0]); out[o + 1] = u8(p[1]); out[o + 2] = u8(p[2]);
    }
  }
  return out;
}

// ---- Object eraser ------------------------------------------------------
/** The square of photo the eraser model should look at for this hole. */
export function eraseBox(hole, w, h) {
  const need = Math.max(hole.w, hole.h);
  const side = Math.min(Math.max(w, h), Math.max(Math.round(need * 2.4), Math.min(512, Math.max(w, h))));
  const bw = Math.min(side, w), bh = Math.min(side, h);
  const x = clamp(Math.round(hole.x + hole.w / 2 - bw / 2), 0, w - bw);
  const y = clamp(Math.round(hole.y + hole.h / 2 - bh / 2), 0, h - bh);
  return { x, y, w: bw, h: bh };
}
/** Region RGBA + region mask (255 = remove) -> model input. */
export function eraseTensor(rgba, mask, w, h, size) {
  const n = size * size;
  const c = resample(rgba, w, h, 4, size, size, undefined, 3);
  const m = resample(mask, w, h, 1, size, size);
  const t = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const known = m[i] < 8 ? 1 : 0;
    t[i] = known - 0.5;
    for (let k = 0; k < 3; k++) t[(k + 1) * n + i] = (c[i * 3 + k] / 127.5 - 1) * known;
  }
  return t;
}
/** Lay the model's answer over the hole, with a soft seam. Changes `rgba`. */
export function eraseApply(rgba, mask, w, h, answer, size) {
  const n = size * size;
  const small = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) small[i * 3 + c] = clamp(answer[c * n + i] * 127.5 + 127.5, 0, 255);
  const big = resample(small, size, size, 3, w, h);
  const r = Math.max(1, Math.round(Math.max(w, h) / 400));
  const f = Float32Array.from(mask, (v) => (v > 8 ? 1 : 0));
  const seam = boxMean(f, w, h, r);
  for (let i = 0; i < w * h; i++) {
    const t = f[i] ? 1 : Math.min(1, seam[i] * 1.6);
    if (t) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = u8(rgba[i * 4 + c] + (big[i * 3 + c] - rgba[i * 4 + c]) * t);
  }
  return rgba;
}
/** Make a painted mask a little bigger, so no edge of the object is left. */
export function widen(mask, w, h, r) {
  const m = boxMean(Float32Array.from(mask, (v) => (v > 100 ? 1 : 0)), w, h, r);
  const o = new Uint8ClampedArray(w * h);
  for (let i = 0; i < o.length; i++) o[i] = m[i] > 0.02 ? 255 : 0;
  return o;
}

// ---- Enhance ------------------------------------------------------------
/** Sharpen and enlarge in tiles. Output is outW x outH RGBA. `infer` takes a
 *  1x3xTxT tensor (0..1) and returns the picture four times bigger. */
export async function enhance(rgba, w, h, outW, outH, tile, infer, step = () => {}, stopped = () => false) {
  const edge = 12, inner = tile - edge * 2;
  const nx = Math.ceil(w / inner), ny = Math.ceil(h / inner);
  const big = { w: w * 4, h: h * 4 };
  const kx = big.w / outW, ky = big.h / outH;
  const out = new Uint8ClampedArray(outW * outH * 4);
  const t = new Float32Array(3 * tile * tile);
  const T = tile * 4;
  let done = 0;
  for (let ty = 0; ty < ny; ty++) {
    for (let tx = 0; tx < nx; tx++) {
      // A real pause, so a Stop message can be heard between two tiles.
      await new Promise((r) => setTimeout(r));
      if (stopped()) return null;
      const ox = tx * inner - edge, oy = ty * inner - edge;
      for (let y = 0; y < tile; y++) {
        const sy = mirror(oy + y, h) * w;
        for (let x = 0; x < tile; x++) {
          const s = (sy + mirror(ox + x, w)) * 4, o = y * tile + x;
          t[o] = rgba[s] / 255; t[o + tile * tile] = rgba[s + 1] / 255; t[o + 2 * tile * tile] = rgba[s + 2] / 255;
        }
      }
      const a = await infer(t);
      // Output pixels whose centre falls in this tile's inner part.
      const X0 = Math.ceil((tx * inner * 4) / kx - 0.5), X1 = Math.min(outW, Math.ceil(((tx + 1) * inner * 4) / kx - 0.5));
      const Y0 = Math.ceil((ty * inner * 4) / ky - 0.5), Y1 = Math.min(outH, Math.ceil(((ty + 1) * inner * 4) / ky - 0.5));
      const bx = ox * 4, by = oy * 4;
      for (let y = Math.max(0, Y0); y < Y1; y++) {
        const a0 = clamp(Math.floor(y * ky - by), 0, T - 1), a1 = clamp(Math.ceil((y + 1) * ky - by), a0 + 1, T);
        for (let x = Math.max(0, X0); x < X1; x++) {
          const b0 = clamp(Math.floor(x * kx - bx), 0, T - 1), b1 = clamp(Math.ceil((x + 1) * kx - bx), b0 + 1, T);
          const o = (y * outW + x) * 4, n = 255 / ((a1 - a0) * (b1 - b0));
          for (let c = 0; c < 3; c++) {
            let v = 0;
            for (let j = a0; j < a1; j++) for (let i = b0; i < b1; i++) v += a[c * T * T + j * T + i];
            out[o + c] = v * n;
          }
          out[o + 3] = 255;
        }
      }
      step(++done / (nx * ny));
    }
  }
  return out;
}
const mirror = (i, n) => { if (n === 1) return 0; const p = 2 * n - 2; i = ((i % p) + p) % p; return i < n ? i : p - i; };
