'use strict';
// The model download against a local server that misbehaves the way real
// connections do: drops mid-way, goes quiet, fails outright.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const models = require('../../src/core/models');

const DATA = crypto.randomBytes(3 * 1024 * 1024 + 123);
const SHA = crypto.createHash('sha256').update(DATA).digest('hex');

// opts.drop: close the socket after this many bytes (first request only)
// opts.stall: stop sending after this many bytes (first request only)
// opts.fail: answer every request with this status
function serve(opts = {}) {
  const log = [];
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-/.exec(req.headers.range || '');
    const from = m ? Number(m[1]) : 0;
    log.push({ from });
    if (opts.fail) {
      res.writeHead(opts.fail);
      return res.end();
    }
    const first = log.length === 1;
    const body = DATA.subarray(from);
    res.writeHead(m ? 206 : 200, { 'Content-Length': body.length, ...(m ? { 'Content-Range': `bytes ${from}-${DATA.length - 1}/${DATA.length}` } : {}) });
    let pos = 0;
    const step = 16 * 1024;
    (function pump() {
      if (res.destroyed) return;
      if (first && opts.drop && from + pos >= opts.drop) return req.socket.destroy();
      if (first && opts.stall && from + pos >= opts.stall) return; // goes quiet, never closes
      if (pos >= body.length) return res.end();
      res.write(body.subarray(pos, pos + step));
      pos += step;
      setImmediate(pump);
    })();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, log, url: `http://127.0.0.1:${server.address().port}/m.bin` })));
}

function setup(url) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-dl-'));
  const specs = path.join(dir, 'specs.json');
  fs.writeFileSync(specs, JSON.stringify({ 'whisper-base': { url, sha256: SHA, size: DATA.length } }));
  process.env.H_CLIP_TEST_MODELS = specs;
  return dir;
}

test('download: plain run lands the file and checks its hash', async () => {
  const s = await serve();
  const base = setup(s.url);
  try {
    const calls = [];
    const p = await models.download(base, 'whisper-base', { onProgress: (x) => calls.push(x) });
    assert.ok(fs.readFileSync(p).equals(DATA));
    assert.ok(models.isReady(base, 'whisper-base'));
    assert.equal(calls.at(-1).received, DATA.length);
    // Progress is throttled: ~200 packets of 16 KB, a handful of events.
    assert.ok(calls.length < 20, `got ${calls.length} progress events`);
  } finally {
    s.server.close();
  }
});

test('download: a dropped connection is retried and continues from where it stopped', async () => {
  const s = await serve({ drop: 1024 * 1024 });
  const base = setup(s.url);
  try {
    const calls = [];
    const p = await models.download(base, 'whisper-base', { backoffMs: 10, onProgress: (x) => calls.push(x) });
    assert.ok(fs.readFileSync(p).equals(DATA));
    assert.equal(s.log.length, 2);
    assert.equal(s.log[0].from, 0);
    // It asks only for what is not on disk yet (how much arrived before the
    // drop depends on the system's network buffers).
    assert.ok(s.log[1].from > 0 && s.log[1].from <= 1024 * 1024 + 16 * 1024, `resumed from ${s.log[1].from}`);
    assert.ok(calls.some((c) => c.retry === 1), 'the screen is told about the retry');
  } finally {
    s.server.close();
  }
});

test('download: a connection that goes quiet is dropped and retried', async () => {
  const s = await serve({ stall: 512 * 1024 });
  const base = setup(s.url);
  try {
    const p = await models.download(base, 'whisper-base', { backoffMs: 10, stallMs: 400 });
    assert.ok(fs.readFileSync(p).equals(DATA));
    assert.equal(s.log.length, 2);
    assert.ok(s.log[1].from > 0);
  } finally {
    s.server.close();
  }
});

test('download: when every retry fails it says so plainly and keeps what it has', async () => {
  const s = await serve({ fail: 503 });
  const base = setup(s.url);
  try {
    await assert.rejects(models.download(base, 'whisper-base', { backoffMs: 1, retries: 3 }), (e) => e.code === 'DOWNLOAD_STOPPED' && /DOWNLOAD_STOPPED/.test(e.message));
    assert.equal(s.log.length, 4);
  } finally {
    s.server.close();
  }
});

test('download: a missing file (404) is not retried', async () => {
  const s = await serve({ fail: 404 });
  const base = setup(s.url);
  try {
    await assert.rejects(models.download(base, 'whisper-base', { backoffMs: 1 }), /DOWNLOAD_STOPPED/);
    assert.equal(s.log.length, 1);
  } finally {
    s.server.close();
  }
});

test('download: Cancel stops a quiet connection at once', async () => {
  const s = await serve({ stall: 256 * 1024 });
  const base = setup(s.url);
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 300);
    const t0 = Date.now();
    await assert.rejects(models.download(base, 'whisper-base', { signal: ctrl.signal, stallMs: 60000 }), /Cancelled/);
    assert.ok(Date.now() - t0 < 3000);
    // What arrived stays for next time.
    assert.ok(fs.statSync(models.modelPath(base, 'whisper-base') + '.part').size > 0);
  } finally {
    s.server.close();
  }
});

test('download: plain http is refused except to this computer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-dl-'));
  const specs = path.join(dir, 'specs.json');
  fs.writeFileSync(specs, JSON.stringify({ 'whisper-base': { url: 'http://example.com/m.bin', sha256: SHA, size: DATA.length } }));
  process.env.H_CLIP_TEST_MODELS = specs;
  await assert.rejects(models.download(dir, 'whisper-base', { retries: 0 }), /non-https/);
});

// The app downloads through Electron's network stack (net.fetch), which trusts the
// certificates the computer trusts and uses its proxy settings. Node's own https
// has its own certificate list, so antivirus or a company proxy that checks
// HTTPS made every download fail. The download takes any fetch function.
function spyFetch() {
  const calls = [];
  const fn = (url, init) => {
    calls.push({ url, range: init && init.headers && init.headers.Range });
    return fetch(url, init);
  };
  return { fn, calls };
}

test('download: goes through the fetch it is given, and resumes with a Range', async () => {
  const s = await serve({ drop: 1024 * 1024 });
  const base = setup(s.url);
  try {
    const f = spyFetch();
    const p = await models.download(base, 'whisper-base', { fetch: f.fn, backoffMs: 10 });
    assert.ok(fs.readFileSync(p).equals(DATA));
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[0].range, undefined);
    assert.match(f.calls[1].range, /^bytes=\d+-$/);
  } finally {
    s.server.close();
  }
});

test('download: setFetch sets the fetch every later download uses', async () => {
  const s = await serve();
  const base = setup(s.url);
  const f = spyFetch();
  try {
    models.setFetch(f.fn);
    await models.download(base, 'whisper-base', {});
    assert.equal(f.calls.length, 1);
  } finally {
    models.setFetch(null);
    s.server.close();
  }
});

test('download: a redirect that lands on plain http is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-dl-'));
  const specs = path.join(dir, 'specs.json');
  fs.writeFileSync(specs, JSON.stringify({ 'whisper-base': { url: 'https://example.org/m.bin', sha256: SHA, size: DATA.length } }));
  process.env.H_CLIP_TEST_MODELS = specs;
  const fake = async () => ({ url: 'http://example.com/m.bin', status: 200, headers: new Headers(), body: null });
  await assert.rejects(models.download(dir, 'whisper-base', { fetch: fake, retries: 0 }), /non-https/);
});

test.after(() => delete process.env.H_CLIP_TEST_MODELS);
