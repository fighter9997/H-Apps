'use strict';

// The speech and language models live outside the installer (they are large)
// and are fetched once, on first use, from Hugging Face. Each file is checked
// against a pinned SHA-256 before it is used, so a changed or broken download
// is never run.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');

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
  // Smart ranking (optional): rates candidate moments and writes titles.
  'llm': {
    kind: 'llm',
    file: 'Qwen3.5-4B-Q4_K_M.gguf',
    url: `${HF}/ggml-org/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf`,
    sha256: '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14',
    size: 3032091584,
    license: 'Apache-2.0',
  },
};

function modelsDir(base) {
  return path.join(base, 'models');
}

function modelPath(base, id) {
  const m = MODELS[id];
  if (!m) throw new Error(`Unknown model ${id}`);
  return path.join(modelsDir(base), m.file);
}

function isReady(base, id) {
  const p = modelPath(base, id);
  try {
    const st = fs.statSync(p);
    return !MODELS[id].size || st.size === MODELS[id].size;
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

function get(url, headers, signal, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'H-Clip', ...headers }, signal }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects > 8) return reject(new Error('Too many redirects'));
        const next = new URL(res.headers.location, url).href;
        if (!next.startsWith('https://')) return reject(new Error('Refused a non-https redirect'));
        return resolve(get(next, headers, signal, redirects + 1));
      }
      resolve(res);
    });
    req.on('error', reject);
  });
}

// Downloads into <file>.part, resuming a partial download, then checks the hash.
// onProgress({ received, total })
async function download(base, id, { onProgress, signal } = {}) {
  const m = MODELS[id];
  if (!m) throw new Error(`Unknown model ${id}`);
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
  if (!m.size || have < m.size) {
    const res = await get(m.url, have ? { Range: `bytes=${have}-` } : {}, signal);
    if (res.statusCode === 200 && have) have = 0; // server ignored the range
    else if (res.statusCode !== 200 && res.statusCode !== 206) {
      res.resume();
      throw new Error(`Download failed (HTTP ${res.statusCode})`);
    }
    const total = m.size || have + Number(res.headers['content-length'] || 0);
    const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
    let received = have;
    await new Promise((resolve, reject) => {
      res.on('data', (d) => {
        received += d.length;
        if (onProgress) onProgress({ received, total });
      });
      res.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      res.pipe(out);
    });
  }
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

module.exports = { MODELS, modelsDir, modelPath, isReady, download, remove, sha256File };
