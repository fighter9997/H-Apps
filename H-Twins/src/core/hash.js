'use strict';

// Two kinds of fingerprints:
// - a SHA-256 of the whole file, for photos that are exactly the same;
// - a perceptual hash (pHash, from a DCT of a 32x32 grey version) plus a
//   difference hash (dHash, 9x8), for photos that look the same after a
//   resize, a new JPEG quality, a format change or small edits.

const crypto = require('node:crypto');
const fs = require('node:fs');

let sharp = null;
function getSharp() {
  if (!sharp) {
    sharp = require('sharp');
    sharp.cache(false);
    sharp.concurrency(1); // we run several photos at once ourselves
  }
  return sharp;
}

function fileDigest(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(p, { highWaterMark: 1 << 20 });
    s.on('error', reject);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

// 32x32 DCT-II cosine table.
const N = 32;
const COS = new Float64Array(N * N);
for (let k = 0; k < N; k++) for (let n = 0; n < N; n++) COS[k * N + n] = Math.cos(((2 * n + 1) * k * Math.PI) / (2 * N));

// Returns the 64-bit hash as a 16-character hex string.
function bitsToHex(bits) {
  let hex = '';
  for (let i = 0; i < 64; i += 4) hex += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16);
  return hex;
}

function phashFromGrey(px) {
  // Rows first, then columns, keeping only the 8x8 lowest frequencies.
  const rows = new Float64Array(N * 8);
  for (let y = 0; y < N; y++) {
    for (let k = 0; k < 8; k++) {
      let s = 0;
      for (let x = 0; x < N; x++) s += px[y * N + x] * COS[k * N + x];
      rows[y * 8 + k] = s;
    }
  }
  const coef = new Float64Array(64);
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < N; y++) s += rows[y * 8 + v] * COS[u * N + y];
      coef[u * 8 + v] = s;
    }
  }
  const ac = Array.from(coef.slice(1)).sort((a, b) => a - b);
  const median = (ac[31] + ac[32]) / 2;
  const bits = new Array(64);
  for (let i = 0; i < 64; i++) bits[i] = coef[i] > median ? 1 : 0;
  bits[0] = 0; // the overall brightness says little about content
  return bitsToHex(bits);
}

function dhashFromGrey(px) {
  // 9 wide, 8 tall: each bit says if a pixel is brighter than the one on its right.
  const bits = new Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits[y * 8 + x] = px[y * 9 + x] < px[y * 9 + x + 1] ? 1 : 0;
  return bitsToHex(bits);
}

const POP = new Uint8Array(256);
for (let i = 0; i < 256; i++) POP[i] = (i & 1) + POP[i >> 1];

// Hamming distance of two 16-character hex hashes (0..64).
function distance(a, b) {
  let d = 0;
  for (let i = 0; i < 16; i += 2) d += POP[parseInt(a.substr(i, 2), 16) ^ parseInt(b.substr(i, 2), 16)];
  return d;
}

// `input` is a path or a Buffer (a decoded copy, e.g. a HEIC turned into JPEG).
async function imageHash(input) {
  const s = getSharp();
  const opts = { failOn: 'none', limitInputPixels: 400e6, animated: false };
  const meta = await s(input, opts).metadata();
  const w = (meta.autoOrient && meta.autoOrient.width) || meta.width;
  const h = (meta.autoOrient && meta.autoOrient.height) || meta.height;
  if (!w || !h) throw new Error('Not a readable image');
  const base = () => s(input, opts).rotate().flatten({ background: '#ffffff' }).greyscale();
  const [p, d] = await Promise.all([
    base().resize(N, N, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer(),
    base().resize(9, 8, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer(),
  ]);
  return { ph: phashFromGrey(p), dh: dhashFromGrey(d), width: w, height: h };
}

async function thumbnail(input, size, quality = 78) {
  const s = getSharp();
  const buf = await s(input, { failOn: 'none', limitInputPixels: 400e6, animated: false })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

module.exports = { fileDigest, imageHash, thumbnail, distance, phashFromGrey, dhashFromGrey };
