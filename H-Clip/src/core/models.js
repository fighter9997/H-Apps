'use strict';

// The speech and language models live outside the installer (they are large)
// and are fetched once, on first use, from Hugging Face or, for the Arabic
// model we convert ourselves, from this project's own release. Each file is checked
// against a pinned SHA-256 before it is used, so a changed or broken download
// is never run.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const HF = 'https://huggingface.co';

// sha256 and size come from the Hugging Face file pages (x-linked-etag /
// x-linked-size), read by CI: the "Model checksums" job in .github/workflows/clip.yaml.
const MODELS = {
  'whisper-turbo': {
    kind: 'speech',
    file: 'ggml-large-v3-turbo-q5_0.bin',
    url: `${HF}/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin`,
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
    url: `${HF}/ggerganov/whisper.cpp/resolve/main/ggml-base.bin`,
    sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
    size: 147951465,
    license: 'MIT',
  },
  // Smart titles (optional): writes a title for each chosen clip.
  'llm': {
    kind: 'llm',
    file: 'Qwen3.5-4B-Q4_K_M.gguf',
    url: `${HF}/ggml-org/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf`,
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
// followed by the fetch itself; where it lands must still be https.
async function get(fetchFn, url, headers, signal) {
  if (!allowed(url)) throw new Error('Refused a non-https download');
  const res = await fetchFn(url, { headers: { 'User-Agent': 'H-Clip', ...headers }, signal, redirect: 'follow' });
  if (res.url && !allowed(res.url)) {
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

// One attempt: fetch from `have` to the end into `part`. Resolves with the new
// size of `part`; rejects when the connection fails, closes early, or sends
// nothing for `stallMs` (some connections go quiet without ever closing).
async function fetchOnce(m, part, have, { fetchFn, signal, stallMs, onBytes }) {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  if (signal) signal.addEventListener('abort', abort, { once: true });
  let stalled = false;
  let timer = null;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      ctrl.abort();
    }, stallMs);
  };
  let res = null;
  try {
    arm();
    res = await get(fetchFn, m.url, have ? { Range: `bytes=${have}-` } : {}, ctrl.signal);
    if (res.status === 200 && have) have = 0; // the server ignored the range: start over
    else if (res.status === 416 && have) {
      res.body.resume();
      return have; // nothing left to send
    } else if (res.status !== 200 && res.status !== 206) {
      res.body.resume();
      throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    }
    const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
    let got = have;
    res.body.on('data', (d) => {
      got += d.length;
      arm();
      onBytes(got);
    });
    await pipeline(res.body, out);
    // Some servers close the connection early without an error.
    const length = res.headers.get('content-length');
    if (length && got - have < Number(length)) throw new Error('The connection closed early');
    return got;
  } catch (e) {
    if (res && res.body) res.body.destroy();
    if (signal && signal.aborted) throw cancelled();
    if (stalled) throw new Error('No data for a while');
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', abort);
  }
}

// Downloads into <file>.part, then checks the SHA-256. A dropped or stalled
// connection is retried, continuing from what is already on disk. It gives up
// after `retries` failures in a row with no new bytes; pressing Start again
// continues from the same place, so no byte is fetched twice.
// onProgress({ received, total, speed, retry, retries }) runs at most every
// `every` ms, plus once at the end: a progress event per network packet
// (tens of thousands per model) floods the window.
async function download(base, id, { onProgress, signal, fetch: fetchFn = defaultFetch || globalThis.fetch, retries = 6, stallMs = Number(process.env.H_CLIP_STALL_MS) || 30000, backoffMs = 1000, every = 200 } = {}) {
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
  let last = 0;
  let speed = 0;
  let mark = { t: Date.now(), b: have };
  let retry = 0;
  const report = (received, force) => {
    const now = Date.now();
    if (now - mark.t >= 1000) {
      const s = ((received - mark.b) * 1000) / (now - mark.t);
      speed = speed ? speed * 0.6 + s * 0.4 : s;
      mark = { t: now, b: received };
    }
    if (!onProgress || (!force && now - last < every)) return;
    last = now;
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
        onBytes: (b) => {
          // Bytes are flowing again: the count of retries in a row starts over
          // and the screen stops saying it is retrying.
          if (retry) {
            retry = 0;
            report(b, true);
          } else report(b, false);
        },
      });
      if (!total) break;
      if (have < total) throw new Error('The connection closed early');
    } catch (e) {
      if (e.cancelled) throw e;
      try {
        have = fs.statSync(part).size;
      } catch {
        have = 0;
      }
      // 4xx other than a timeout or rate limit will not fix itself.
      const permanent = e.status && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status);
      if (permanent || retry >= retries) {
        throw Object.assign(new Error(`DOWNLOAD_STOPPED: the model download stopped (${e.message}). Check the internet connection and start again; it continues from where it stopped.`), { code: 'DOWNLOAD_STOPPED', received: have, total });
      }
      retry++;
      speed = 0;
      mark = { t: Date.now(), b: have };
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
  fs.renameSync(part, dest);
  return dest;
}

function remove(base, id) {
  const p = modelPath(base, id);
  fs.rmSync(p, { force: true });
  fs.rmSync(p + '.part', { force: true });
}

module.exports = { MODELS, spec, modelsDir, modelPath, isReady, download, remove, sha256File, setFetch };
