import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, LANGS, detect } from '../web/js/i18n.js';
import * as img from '../web/js/imaging.js';
import { crc32, zip } from '../web/js/zip.js';

const web = path.join(import.meta.dirname, '../web');
const photo = (w, h, f) => { const o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; o.set(f(x, y), i); o[i + 3] = 255; } return o; };

test('every text exists in every language and keeps its placeholders', () => {
  for (const [k, v] of Object.entries(all)) {
    const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    for (const l of Object.keys(LANGS)) { assert.ok(v[l], `${k} ${l}`); assert.equal(holes(v[l]), holes(v.en), `${k} ${l}`); }
  }
});
test('the device language is picked, English otherwise', () => {
  assert.equal(detect(['ar-IQ', 'en']), 'ar');
  assert.equal(detect(['pt-BR']), 'pt');
  assert.equal(detect(['fr-FR', 'hi']), 'hi');
  assert.equal(detect(['ja']), 'en');
});
test('model parts on disk match their list', () => {
  const m = JSON.parse(fs.readFileSync(path.join(web, 'models/models.json')));
  for (const f of [...m.engine, ...Object.values(m.models).flatMap((x) => x.files)]) {
    const b = fs.readFileSync(path.join(web, f.path));
    assert.equal(b.length, f.size, f.path);
    assert.ok(b.length <= 24 * 1024 * 1024);
    assert.equal(crypto.createHash('sha256').update(b).digest('hex'), f.sha256, f.path);
  }
});
test('every file the offline shell lists exists', () => {
  const list = JSON.parse(/const SHELL = (\[.*\]);/.exec(fs.readFileSync(path.join(web, 'sw.js'), 'utf8'))[1]);
  for (const u of list) assert.ok(fs.existsSync(path.join(web, u)), u);
});
test('resampling keeps flat colour and average', () => {
  const p = photo(301, 97, () => [10, 200, 90]);
  const s = img.resample(p, 301, 97, 4, 64, 64, undefined, 3);
  for (let i = 0; i < s.length; i += 3) { assert.ok(Math.abs(s[i] - 10) < 0.01); assert.ok(Math.abs(s[i + 1] - 200) < 0.01); }
  const big = img.resample(p, 301, 97, 4, 640, 300, { x: 20, y: 10, w: 50, h: 40 }, 3);
  assert.ok(Math.abs(big[300 * 640 * 1.5 | 0] - [10, 200, 90][(300 * 640 * 1.5 | 0) % 3]) < 0.01);
});
test('a rough mask snaps to the real edge of the subject', () => {
  // A dark disc on a light ground; the mask is a blurry, slightly wrong copy.
  const N = 400, p = photo(N, N, (x, y) => (Math.hypot(x - 200, y - 200) < 110 ? [40, 30, 30] : [230, 225, 220]));
  const small = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) small[y * 128 + x] = 1 / (1 + Math.exp((Math.hypot((x + 0.5) * N / 128 - 200, (y + 0.5) * N / 128 - 200) - 112) / 2.5));
  const a = img.growMask(p, N, N, small, 128, { x: 0, y: 0, w: N, h: N });
  const plain = img.resample(small, 128, 128, 1, N, N);
  const wrong = (m, t) => { let n = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((m[y * N + x] > t) !== (Math.hypot(x - 200, y - 200) < 110)) n++; return n; };
  assert.ok(wrong(a, 127) < wrong(plain, 0.5) * 0.75, `${wrong(a, 127)} pixels off, ${wrong(plain, 0.5)} without the step`);
  assert.equal(a[200 * N + 200], 255);
  assert.equal(a[5], 0);
});
test('old background colour leaves half-transparent pixels', () => {
  // 50% red over green background must come back as red.
  const N = 200, p = photo(N, N, (x) => (x < 95 ? [220, 20, 20] : x < 105 ? [120, 120, 20] : [20, 220, 20]));
  const a = new Uint8ClampedArray(N * N);
  for (let i = 0; i < a.length; i++) { const x = i % N; a[i] = x < 95 ? 255 : x < 105 ? 128 : 0; }
  const o = img.cutPixels(new Uint8ClampedArray(p.length), p, a, img.colourMaps(p, a, N, N), N, N);
  const i = (100 * N + 100) * 4;
  assert.ok(o[i] > 190 && o[i + 1] < 60, `${o.slice(i, i + 4)}`);
  assert.deepEqual([...o.slice((100 * N + 10) * 4, (100 * N + 10) * 4 + 4)], [220, 20, 20, 255]);
  assert.equal(o[(100 * N + 150) * 4 + 3], 0);
});
test('eraser changes the hole and its seam only', () => {
  const N = 300, p = photo(N, N, (x, y) => [x % 256, y % 256, 7]), before = p.slice(), m = new Uint8ClampedArray(N * N);
  for (let y = 120; y < 160; y++) for (let x = 100; x < 180; x++) m[y * N + x] = 255;
  img.eraseApply(p, m, N, N, new Float32Array(3 * 64 * 64).fill(1), 64);
  assert.deepEqual([...p.slice((140 * N + 140) * 4, (140 * N + 140) * 4 + 3)], [255, 255, 255]);
  for (const [x, y] of [[10, 10], [140, 110], [90, 140], [299, 299]]) assert.equal(p[(y * N + x) * 4 + 2], before[(y * N + x) * 4 + 2]);
});
test('the eraser window always covers the hole and stays inside', () => {
  for (const [w, h] of [[4000, 3000], [300, 900], [512, 512]]) for (const o of [{ x: 0, y: 0, w: 40, h: 40 }, { x: w - 50, y: h - 60, w: 50, h: 60 }, { x: 0, y: 0, w, h }]) {
    const b = img.eraseBox(o, w, h);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h);
    assert.ok(b.x <= o.x && b.y <= o.y && b.x + b.w >= o.x + o.w && b.y + b.h >= o.y + o.h, JSON.stringify([w, h, o, b]));
  }
});
test('sharpening tiles join with no gaps, at every output size', async () => {
  const w = 401, h = 230, T = 64, p = photo(w, h, (x, y) => [x * 0.6, y, 90]);
  // Stand-in model: plain 4x enlargement.
  const model = async (t) => { const o = new Float32Array(3 * T * T * 16); for (let c = 0; c < 3; c++) for (let y = 0; y < T * 4; y++) for (let x = 0; x < T * 4; x++) o[c * T * T * 16 + y * T * 4 + x] = t[c * T * T + (y >> 2) * T + (x >> 2)]; return o; };
  for (const [W, H] of [[w, h], [w * 2, h * 2], [w * 4, h * 4], [1000, 573]]) {
    const o = await img.enhance(p, w, h, W, H, T, model);
    for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
      const i = (y * W + x) * 4;
      assert.equal(o[i + 3], 255);
      assert.ok(Math.abs(o[i] - ((x + 0.5) * w / W - 0.5) * 0.6) < 3 && Math.abs(o[i + 1] - ((y + 0.5) * h / H - 0.5)) < 3, `${W}x${H} at ${x},${y}: ${o[i]},${o[i + 1]}`);
    }
  }
  assert.equal(await img.enhance(p, w, h, w, h, T, model, undefined, () => true), null);
});
test('ZIP is valid', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = await zip([{ name: 'صورة.png', blob: new Blob(['hello']) }, { name: 'b.png', blob: new Blob(['world!']) }]);
  const v = new DataView(await z.arrayBuffer());
  assert.equal(v.getUint32(0, true), 0x04034b50);
  assert.equal(v.getUint16(v.byteLength - 12, true), 2);
  assert.equal(v.getUint32(v.getUint32(v.byteLength - 6, true), true), 0x02014b50);
});
