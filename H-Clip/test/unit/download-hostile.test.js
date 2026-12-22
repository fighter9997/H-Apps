'use strict';
// The model download against answers a filtered or broken line really gives:
// a block page or captive portal answering 200 to a resume, a resume from the
// wrong place, a full disk, a line that trickles a few bytes forever, a clock
// that jumps back, and an antivirus holding the finished file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const models = require('../../src/core/models');

const DATA = crypto.randomBytes(3 * 1024 * 1024 + 77);
const SHA = crypto.createHash('sha256').update(DATA).digest('hex');
const URL_ = 'https://example.test/m.bin';
const PORTAL = Buffer.from('<html><body>Please log in to the Wi-Fi</body></html>');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-hostile-'));
  const specs = path.join(dir, 'specs.json');
  fs.writeFileSync(specs, JSON.stringify({ 'whisper-base': { url: URL_, sha256: SHA, size: DATA.length } }));
  process.env.H_CLIP_TEST_MODELS = specs;
  return dir;
}
const partOf = (base) => models.modelPath(base, 'whisper-base') + '.part';

function reply(status, body, headers = {}) {
  return new Response(body, { status, headers: { 'Content-Length': String(body.length), ...headers } });
}
// The honest server: 206 from the asked byte, or 200 for the whole file.
function honest(init) {
  const m = /bytes=(\d+)-/.exec((init && init.headers && init.headers.Range) || '');
  if (!m) return reply(200, DATA);
  const from = Number(m[1]);
  return reply(206, DATA.subarray(from), { 'Content-Range': `bytes ${from}-${DATA.length - 1}/${DATA.length}` });
}
const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`still running after ${ms} ms`)), ms))]);

test('a portal page answering 200 to a resume does not wipe what is on disk', async () => {
  const base = setup();
  fs.mkdirSync(path.dirname(partOf(base)), { recursive: true });
  fs.writeFileSync(partOf(base), DATA.subarray(0, 1024 * 1024));
  const asked = [];
  let n = 0;
  const fetch = async (url, init) => {
    asked.push(init.headers.Range || '');
    return n++ === 0 ? reply(200, PORTAL, { 'Content-Type': 'text/html' }) : honest(init);
  };
  const p = await within(models.download(base, 'whisper-base', { fetch, backoffMs: 1 }), 5000);
  assert.ok(fs.readFileSync(p).equals(DATA));
  // The second try still asks only for what was missing.
  assert.equal(asked[1], `bytes=${1024 * 1024}-`);
});

test('a full file (200, right length) to a resume is taken from the start', async () => {
  const base = setup();
  fs.mkdirSync(path.dirname(partOf(base)), { recursive: true });
  fs.writeFileSync(partOf(base), DATA.subarray(0, 500000));
  const fetch = async () => reply(200, DATA, { 'Content-Type': 'application/octet-stream' });
  const p = await within(models.download(base, 'whisper-base', { fetch, backoffMs: 1 }), 5000);
  assert.ok(fs.readFileSync(p).equals(DATA));
});

test('a 206 that starts from the wrong byte is not glued onto the file', async () => {
  const base = setup();
  fs.mkdirSync(path.dirname(partOf(base)), { recursive: true });
  fs.writeFileSync(partOf(base), DATA.subarray(0, 1024 * 1024));
  let n = 0;
  const fetch = async (url, init) => (n++ === 0 ? reply(206, DATA, { 'Content-Range': `bytes 0-${DATA.length - 1}/${DATA.length}` }) : honest(init));
  const p = await within(models.download(base, 'whisper-base', { fetch, backoffMs: 1 }), 5000);
  assert.ok(fs.readFileSync(p).equals(DATA));
});

test('a 206 without Content-Range is taken when its length is exactly what was missing', async () => {
  const base = setup();
  fs.mkdirSync(path.dirname(partOf(base)), { recursive: true });
  fs.writeFileSync(partOf(base), DATA.subarray(0, 1024 * 1024));
  let n = 0;
  const fetch = async (url, init) => {
    const from = Number(/bytes=(\d+)-/.exec(init.headers.Range)[1]);
    // First a 206 of the whole file with no range header (wrong), then the right rest.
    return n++ === 0 ? reply(206, DATA) : reply(206, DATA.subarray(from));
  };
  const p = await within(models.download(base, 'whisper-base', { fetch, backoffMs: 1 }), 5000);
  assert.ok(fs.readFileSync(p).equals(DATA));
  assert.equal(n, 2);
});

test('a portal that answers forever stops with a clear error and keeps the .part', async () => {
  const base = setup();
  fs.mkdirSync(path.dirname(partOf(base)), { recursive: true });
  fs.writeFileSync(partOf(base), DATA.subarray(0, 1024 * 1024));
  const fetch = async () => reply(200, PORTAL, { 'Content-Type': 'text/html' });
  await assert.rejects(within(models.download(base, 'whisper-base', { fetch, backoffMs: 1, retries: 3 }), 5000), /DOWNLOAD_STOPPED/);
  assert.equal(fs.statSync(partOf(base)).size, 1024 * 1024);
});

test('a full disk stops at once and says to free up space', { skip: !fs.existsSync('/dev/full') }, async () => {
  const base = setup();
  fs.mkdirSync(path.dirname(partOf(base)), { recursive: true });
  fs.symlinkSync('/dev/full', partOf(base));
  await assert.rejects(within(models.download(base, 'whisper-base', { fetch: async (u, i) => honest(i), backoffMs: 1 }), 5000), (e) => e.code === 'DISK_FULL' && /DISK_FULL/.test(e.message));
});

test('a line that trickles a few bytes forever is dropped and tried again', async () => {
  const base = setup();
  let n = 0;
  const fetch = async (url, init) => {
    if (n++ > 0) return honest(init);
    let t;
    let pos = 0;
    const body = new ReadableStream({
      start(c) {
        t = setInterval(() => {
          c.enqueue(new Uint8Array(DATA.subarray(pos, pos + 8))); // ~400 bytes a second
          pos += 8;
        }, 20);
      },
      cancel() {
        clearInterval(t);
      },
    });
    init.signal.addEventListener('abort', () => clearInterval(t));
    return new Response(body, { status: 200, headers: { 'Content-Length': String(DATA.length) } });
  };
  const p = await within(models.download(base, 'whisper-base', { fetch, backoffMs: 1, stallMs: 2000, minSpeed: { bytesPerSec: 1024, windowMs: 300 } }), 6000);
  assert.ok(fs.readFileSync(p).equals(DATA));
});

test('progress keeps coming when the clock jumps back', async () => {
  const base = setup();
  const realNow = Date.now;
  let back = 0;
  Date.now = () => realNow() - (back += 3600000);
  try {
    const calls = [];
    const fetch = async () => {
      let pos = 0;
      const body = new ReadableStream({
        async pull(c) {
          if (pos >= DATA.length) return c.close();
          await new Promise((r) => setTimeout(r, 2));
          c.enqueue(new Uint8Array(DATA.subarray(pos, pos + 64 * 1024)));
          pos += 64 * 1024;
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Length': String(DATA.length) } });
    };
    await within(models.download(base, 'whisper-base', { fetch, every: 1, onProgress: (x) => calls.push(x) }), 5000);
    assert.ok(calls.length > 5, `only ${calls.length} progress events`);
  } finally {
    Date.now = realNow;
  }
});

test('a finished file held by an antivirus is moved once it lets go', async () => {
  const base = setup();
  let tries = 0;
  const rename = (a, b) => {
    if (++tries < 4) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    fs.renameSync(a, b);
  };
  const p = await within(models.download(base, 'whisper-base', { fetch: async (u, i) => honest(i), rename, renameDelayMs: 1 }), 5000);
  assert.ok(fs.readFileSync(p).equals(DATA));
  assert.equal(tries, 4);
});

test('a finished file that stays held keeps the .part and says why', async () => {
  const base = setup();
  const rename = () => {
    throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
  };
  await assert.rejects(models.download(base, 'whisper-base', { fetch: async (u, i) => honest(i), rename, renameDelayMs: 1, renameRetries: 3 }), (e) => e.code === 'MODEL_LOCKED');
  assert.equal(fs.statSync(partOf(base)).size, DATA.length);
});

test('a redirect that does not say where it landed is refused', async () => {
  const base = setup();
  const fetch = async () => {
    const r = reply(200, DATA);
    Object.defineProperty(r, 'redirected', { value: true });
    Object.defineProperty(r, 'url', { value: '' });
    return r;
  };
  await assert.rejects(models.download(base, 'whisper-base', { fetch, backoffMs: 1, retries: 1 }), /non-https redirect|DOWNLOAD_STOPPED/);
  assert.ok(!models.isReady(base, 'whisper-base'));
});

test.after(() => delete process.env.H_CLIP_TEST_MODELS);
