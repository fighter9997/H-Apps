'use strict';

// HEIC/HEIF photos (from iPhones) can't be decoded by the bundled image
// library. On macOS the built-in `sips` tool can, so there we turn a HEIC into
// a small JPEG copy in a temporary folder and look at that. The original file
// is only read, never changed.

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SIPS = '/usr/bin/sips';
let tmpDir = null;
let seq = 0;

function canDecodeHeic() {
  return process.platform === 'darwin' && fs.existsSync(SIPS);
}

function heicToJpeg(p, maxSize = 1600) {
  if (!canDecodeHeic()) return Promise.reject(new Error('HEIC is not supported here'));
  if (!tmpDir) tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-heic-'));
  const out = path.join(tmpDir, `${process.pid}-${++seq}.jpg`);
  return new Promise((resolve, reject) => {
    execFile(SIPS, ['-s', 'format', 'jpeg', '-Z', String(maxSize), p, '--out', out], { timeout: 60000 }, (err) => {
      if (err) {
        fs.rmSync(out, { force: true });
        reject(new Error('Could not read this HEIC photo'));
        return;
      }
      try {
        const buf = fs.readFileSync(out);
        resolve(buf);
      } catch (e) {
        reject(e);
      } finally {
        fs.rmSync(out, { force: true });
      }
    });
  });
}

module.exports = { canDecodeHeic, heicToJpeg };
