'use strict';

// The speech and language models live outside the installer (they are large)
// and are fetched once, on first use, from Hugging Face or, for the Arabic
// model we convert ourselves, from this project's own release. Each file is checked
// against a pinned SHA-256 before it is used, so a changed or broken download
// is never run.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const HF = 'https://huggingface.co';
// Each link names one fixed commit of its Hugging Face repo, not "main", so an
// upload to the repo can't change what the app downloads. The "Model checksums"
// job in .github/workflows/clip.yaml fetches every link below and fails when the
// size or SHA-256 there differs from this file.
const WHISPER_REV = '5359861c739e955e79d9a303bcbc70fb988958b1';
const QWEN_REV = '8d43d974efc48399cb58957ad49c8b26bf5a109c';

const MODELS = {
  'whisper-turbo': {
    kind: 'speech',
    file: 'ggml-large-v3-turbo-q5_0.bin',
    url: `${HF}/ggerganov/whisper.cpp/resolve/${WHISPER_REV}/ggml-large-v3-turbo-q5_0.bin`,
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
    size: 574041195,
    license: 'MIT',
  },
  // Arabic: oddadmix/whisper-large-v3-turbo-arabic-dialectal-v2 (Apache-2.0),
  // a fine-tune of the turbo model on dialects including Iraqi, converted to
  // whisper.cpp format and cut to q5_0 by .github/workflows/clip_models.yaml,
  // which checks it rebuilds to this exact SHA-256. On the same clips (eval part
  // arabic): Iraqi read speech 5% wrong words (turbo 9%), a 15-minute Arabic
  // recording 29% (turbo 39%); formal Arabic 10% (turbo 8.5%).
  'whisper-ar': {
    kind: 'speech',
    file: 'ggml-ar-dialectal-v2-q5_0.bin',
    url: 'https://github.com/fighter9997/H-Apps/releases/download/clip-models-v1/ggml-ar-dialectal-v2-q5_0.bin',
    sha256: '325b7dc691ac04174d91abbd58af74543236a146b87ea2f2f9ecfd9b260a9b6a',
    size: 574041195,
    license: 'Apache-2.0',
  },
  // Listens to English videos to find the moments (4.3% of words wrong on a
  // 21-minute talk, about a minute on 4 cores); turbo then writes the captions.
  'whisper-base': {
    kind: 'speech',
    file: 'ggml-base.bin',
    url: `${HF}/ggerganov/whisper.cpp/resolve/${WHISPER_REV}/ggml-base.bin`,
    sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
    size: 147951465,
    license: 'MIT',
  },
  // Smart titles (optional): writes a title for each chosen clip.
  'llm': {
    kind: 'llm',
    file: 'Qwen3.5-4B-Q4_K_M.gguf',
    url: `${HF}/ggml-org/Qwen3.5-4B-GGUF/resolve/${QWEN_REV}/Qwen3.5-4B-Q4_K_M.gguf`,
    sha256: '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14',
    size: 3032091584,
    license: 'Apache-2.0',
  },
};

// Tests point H_CLIP_TEST_MODELS at a JSON file { id: { url, sha256, size } }
// to fetch small stand-in models from a local server. Plain http is allowed
// only to this computer (127.0.0.1 / localhost).
let testSpecs = null;
function spec(id) {
  const m = MODELS[id];
  if (!m) throw new Error(`Unknown model ${id}`);
  const f = process.env.H_CLIP_TEST_MODELS;
  if (!f) return m;
  if (!testSpecs || testSpecs.file !== f) testSpecs = { file: f, map: JSON.parse(fs.readFileSync(f, 'utf8')) };
  return { ...m, ...(testSpecs.map[id] || {}) };
}

function modelsDir(base) {
  return path.join(base, 'models');
}

function modelPath(base, id) {
  return path.join(modelsDir(base), spec(id).file);
}

function isReady(base, id) {
  const p = modelPath(base, id);
  const m = spec(id);
  try {
    const st = fs.statSync(p);
    return !m.size || st.size === m.size;
  } catch {
    return false;
  }
}

function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

function isLoopback(u) {
  return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
}

function allowed(url) {
  const u = new URL(url);
  return u.protocol === 'https:' || isLoopback(u);
}

// The fetch every download uses. In the app it is Electron's net.fetch (set by
// main.js), which goes through Chromium's network stack: it trusts the certificates
// the computer trusts (antivirus and company proxies that check HTTPS add their own)
// and follows the system's proxy settings. Node's https has its own certificate list
// and no proxy, so those downloads failed. Outside Electron (tests) it is Node's fetch.
let defaultFetch = null;
function setFetch(fn) {
  defaultFetch = typeof fn === 'function' ? fn : null;
}

// Returns { status, headers: { get(name) }, body: Node stream }. Redirects are
// followed by the fetch itself; where it lands must still be https. A fetch that
// says it was redirected but not to where is refused too: we can't tell it stayed
// on https.
async function get(fetchFn, url, headers, signal) {
  if (!allowed(url)) throw new Error('Refused a non-https download');
  const res = await fetchFn(url, { headers: { 'User-Agent': 'H-Clip', ...headers }, signal, redirect: 'follow' });
  if ((res.url && !allowed(res.url)) || (res.redirected && !res.url)) {
    try {
      if (res.body) await res.body.cancel();
    } catch {}
    throw new Error('Refused a non-https redirect');
  }
  return { status: res.status, headers: res.headers, body: res.body ? Readable.fromWeb(res.body) : Readable.from([]) };
}

const cancelled = () => Object.assign(new Error('Cancelled'), { cancelled: true });

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(cancelled());
    const t = setTimeout(done, ms);
    function done() {
      if (signal) signal.removeEventListener('abort', stop);
      resolve();
    }
    function stop() {
      clearTimeout(t);
      reject(cancelled());
    }
    if (signal) signal.addEventListener('abort', stop, { once: true });
  });
}

// Errors writing to disk do not fix themselves by asking the server again.
const DISK_FULL = ['ENOSPC', 'EDQUOT'];
const CANT_WRITE = ['EACCES', 'EROFS', 'EPERM'];
function diskError(e, have, total) {
  if (DISK_FULL.includes(e.code))
    return Object.assign(new Error('DISK_FULL: there is no free space left on the disk for the model. Free up some space and press Start again; it continues from where it stopped.'), { code: 'DISK_FULL', received: have, total });
  if (CANT_WRITE.includes(e.code))
    return Object.assign(new Error(`CANT_WRITE: the model can't be saved in its folder (${e.code}). Check that the disk is not read-only and press Start again.`), { code: 'CANT_WRITE', received: have, total });
  return null;
}

// The answer must be the rest of this model before a byte of it touches the
// .part: a captive portal or a filter's block page answers 200 with an HTML page,
// some caches send the whole file to a resume, some send a range from the wrong
// place. Anything that is not what was asked for is retried and the .part is
// left exactly as it was. Returns the byte the answer starts at.
function startOf(res, have, total) {
  const type = (res.headers.get('content-type') || '').toLowerCase();
  const length = Number(res.headers.get('content-length')) || 0;
  if (res.status === 200) {
    if (type.includes('text/html')) throw new Error('The answer was a web page, not the model (a Wi-Fi login or block page?)');
    if (total && length !== total && (have || length)) throw new Error(`The answer had the wrong size (${length} of ${total} bytes)`);
    return 0;
  }
  // 206. A few servers and proxies leave out Content-Range; then the length must be
  // exactly what was missing.
  const range = res.headers.get('content-range');
  if (!range) {
    if (total && length === total - have) return have;
    throw new Error('The server sent a part of the file without saying which');
  }
  const r = /bytes (\d+)-(\d+)\/(\d+|\*)/.exec(range);
  if (!r || Number(r[1]) !== have || (total && r[3] !== '*' && Number(r[3]) !== total)) throw new Error('The server sent the wrong part of the file');
  return have;
}

// Cuts what the server sends at the model's size, so a .part never grows past it.
function capAt(limit, from) {
  let at = from;
  return new Transform({
    transform(chunk, _enc, done) {
      if (!limit) return done(null, chunk);
      const room = limit - at;
      if (room <= 0) return done();
      const piece = chunk.length > room ? chunk.subarray(0, room) : chunk;
      at += piece.length;
      done(null, piece);
    },
  });
}

// One attempt: fetch from `have` to the end into `part`. Resolves with the new
// size of `part`; rejects when the connection fails, closes early, sends
// nothing for `stallMs` (some connections go quiet without ever closing), or
// stays slower than minSpeed.bytesPerSec for minSpeed.windowMs (a filtered line
// can trickle a few bytes just often enough never to look quiet).
async function fetchOnce(m, part, have, { fetchFn, signal, stallMs, minSpeed, onBytes }) {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  if (signal) signal.addEventListener('abort', abort, { once: true });
  let stalled = false;
  let slow = false;
  let timer = null;
  let slowTimer = null;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      ctrl.abort();
    }, stallMs);
  };
  const total = m.size || 0;
  let got = have;
  let res = null;
  try {
    arm();
    res = await get(fetchFn, m.url, have ? { Range: `bytes=${have}-` } : {}, ctrl.signal);
    if (res.status === 416 && have) {
      res.body.resume();
      if (total && have === total) return have; // nothing left to send
      fs.rmSync(part, { force: true }); // the .part is from another version of the file
      throw new Error('The server could not continue this download; starting again');
    }
    if (res.status !== 200 && res.status !== 206) {
      res.body.resume();
      throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    }
    let from;
    try {
      from = startOf(res, have, total);
    } catch (e) {
      res.body.resume();
      throw e;
    }
    // A fetch whose body ignores the abort (seen with some proxies) would leave
    // the read hanging: end it here too.
    ctrl.signal.addEventListener('abort', () => res.body.destroy(new Error('Aborted')), { once: true });
    if (ctrl.signal.aborted) res.body.destroy(new Error('Aborted'));
    const out = fs.createWriteStream(part, { flags: from ? 'a' : 'w' });
    got = from;
    let mark = got;
    if (minSpeed && minSpeed.bytesPerSec > 0) {
      slowTimer = setInterval(() => {
        if (got - mark < (minSpeed.bytesPerSec * minSpeed.windowMs) / 1000) {
          slow = true;
          ctrl.abort();
        }
        mark = got;
      }, minSpeed.windowMs);
    }
    const cap = capAt(total, from);
    cap.on('data', (d) => {
      got += d.length;
      arm();
      onBytes(got);
    });
    await pipeline(res.body, cap, out);
    // Some servers close the connection early without an error.
    const length = Number(res.headers.get('content-length')) || 0;
    if (length && got - from < Math.min(length, total ? total - from : length)) throw new Error('The connection closed early');
    return got;
  } catch (e) {
    if (res && res.body) res.body.destroy();
    if (signal && signal.aborted) throw cancelled();
    const disk = diskError(e, got, total);
    if (disk) throw disk;
    if (slow) throw new Error('The connection was too slow');
    if (stalled) throw new Error('No data for a while');
    throw e;
  } finally {
    clearTimeout(timer);
    clearInterval(slowTimer);
    if (signal) signal.removeEventListener('abort', abort);
  }
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const LOCKED = ['EPERM', 'EBUSY', 'EACCES'];

// Downloads into <file>.part, then checks the SHA-256. A dropped, stalled or
// too-slow connection is retried, continuing from what is already on disk. It
// gives up after `retries` failures in a row in which the .part did not grow by
// at least `growth` bytes (an answer of a few bytes, like a login page, is not
// progress); pressing Start again continues from the same place, so no byte is
// fetched twice. A full or read-only disk stops at once.
// onProgress({ received, total, speed, retry, retries }) runs at most every
// `every` ms, plus once at the end: a progress event per network packet
// (tens of thousands per model) floods the window. Times come from a clock that
// never goes back, so the bar keeps moving when Windows corrects the time.
async function download(
  base,
  id,
  {
    onProgress,
    signal,
    fetch: fetchFn = defaultFetch || globalThis.fetch,
    retries = 6,
    stallMs = Number(process.env.H_CLIP_STALL_MS) || 30000,
    minSpeed = { bytesPerSec: 1024, windowMs: 120000 },
    growth = 1024 * 1024,
    backoffMs = 1000,
    every = 200,
    rename = fs.renameSync,
    renameRetries = 20,
    renameDelayMs = 250,
  } = {}
) {
  const m = spec(id);
  const dest = modelPath(base, id);
  if (isReady(base, id)) return dest;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  let have = 0;
  try {
    have = fs.statSync(part).size;
  } catch {}
  if (m.size && have > m.size) {
    fs.rmSync(part, { force: true });
    have = 0;
  }
  const total = m.size || 0;
  const now = () => performance.now();
  let last = -Infinity;
  let speed = 0;
  let mark = { t: now(), b: have };
  let retry = 0;
  let grewFrom = have;
  const report = (received, force) => {
    const t = now();
    if (t - mark.t >= 1000) {
      const s = ((received - mark.b) * 1000) / (t - mark.t);
      speed = speed ? speed * 0.6 + s * 0.4 : s;
      mark = { t, b: received };
    }
    if (!onProgress || (!force && t - last < every)) return;
    last = t;
    onProgress({ received, total, speed: Math.max(0, Math.round(speed)), retry, retries });
  };
  report(have, true);
  for (;;) {
    if (signal && signal.aborted) throw cancelled();
    if (total && have >= total) break;
    try {
      have = await fetchOnce(m, part, have, {
        fetchFn,
        signal,
        stallMs,
        minSpeed,
        onBytes: (b) => {
          // The file really grew again: the count of retries in a row starts
          // over and the screen stops saying it is retrying.
          if (retry && b - grewFrom >= growth) {
            retry = 0;
            report(b, true);
          } else report(b, false);
          if (b - grewFrom >= growth) grewFrom = b;
        },
      });
      if (!total) break;
      if (have < total) throw new Error('The connection closed early');
    } catch (e) {
      if (e.cancelled || e.code === 'DISK_FULL' || e.code === 'CANT_WRITE') throw e;
      try {
        have = fs.statSync(part).size;
      } catch {
        have = 0;
      }
      grewFrom = Math.min(grewFrom, have);
      // 4xx other than a timeout or rate limit will not fix itself.
      const permanent = e.status && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status);
      if (permanent || retry >= retries) {
        throw Object.assign(new Error(`DOWNLOAD_STOPPED: the model download stopped (${e.message}). Check the internet connection and start again; it continues from where it stopped.`), { code: 'DOWNLOAD_STOPPED', received: have, total });
      }
      retry++;
      speed = 0;
      mark = { t: now(), b: have };
      report(have, true);
      await wait(Math.min(15000, backoffMs * 2 ** (retry - 1)), signal);
    }
  }
  retry = 0;
  report(have, true);
  if (m.sha256) {
    const got = await sha256File(part);
    if (got !== m.sha256) {
      fs.rmSync(part, { force: true });
      throw new Error('The downloaded model did not match its checksum. Please try again.');
    }
  }
  // An antivirus often holds a file it has just seen written; wait for it to let go.
  for (let i = 1; ; i++) {
    try {
      rename(part, dest);
      break;
    } catch (e) {
      if (!LOCKED.includes(e.code)) throw e;
      if (i >= renameRetries)
        throw Object.assign(new Error(`MODEL_LOCKED: the model finished downloading but another program (often an antivirus) is holding the file (${e.code}). Wait a moment and press Start again; nothing is downloaded twice.`), { code: 'MODEL_LOCKED' });
      sleepSync(renameDelayMs);
    }
  }
  return dest;
}

function remove(base, id) {
  const p = modelPath(base, id);
  fs.rmSync(p, { force: true });
  fs.rmSync(p + '.part', { force: true });
}

module.exports = { MODELS, spec, modelsDir, modelPath, isReady, download, remove, sha256File, setFetch };
