'use strict';

// Speech to text with whisper.cpp, fully on this computer.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { runFfmpeg } = require('./ffmpeg');
const { whisperPath } = require('./engines');
const { parseWhisperJson } = require('./transcript');
const { measureLevel } = require('./edges');
const { engineFiles } = require('./winpath');

function threads() {
  const n = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  return Math.max(1, Math.min(8, n - 1));
}

// 16 kHz mono WAV, the format whisper reads. start/end cut a part (seconds).
async function extractAudio(input, out, { start, end, signal, onProgress, duration } = {}) {
  const args = [];
  if (start) args.push('-ss', String(start));
  args.push('-i', input);
  if (end) args.push('-t', String(Math.max(0.1, end - (start || 0))));
  args.push('-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out);
  await runFfmpeg(args, { signal, onProgress: (s) => onProgress && duration && onProgress(Math.min(1, s / duration)) });
  return out;
}

// greedy: one guess per step instead of whisper.cpp's default beam search of
// five. Only for the small fast model: on long audio the large model drifted
// with greedy decoding (33% word errors on a 21-minute talk, 3.2% with beam).
// wav/outBase may be lists: one engine run then reads every file in turn with
// the model loaded once, and each file is heard on its own.
function buildArgs({ model, wav, outBase, language, prompt, greedy }) {
  const args = ['-m', model, '-t', String(threads()), '-l', language || 'auto', '-ml', '1', '-sow', '-ojf', '-pp', '-np'];
  const wavs = [].concat(wav);
  const outs = [].concat(outBase);
  wavs.forEach((w, i) => args.push('-f', w, '-of', outs[i]));
  // -np hides everything but results; -pp brings back the progress lines.
  if (greedy) args.push('-bs', '1', '-bo', '1');
  if (prompt) args.push('--prompt', prompt);
  return args;
}

// Runs whisper-cli on one or more WAV files. onProgress gets 0..1 over all of
// them. Resolves with one { words, language } per file; offsets (seconds,
// one per file) are added to every time.
function runEngine(wavs, { model, language, prompt, greedy, offsets = [], onProgress, signal } = {}) {
  const exe = whisperPath();
  if (!exe) return Promise.reject(new Error('The speech engine is missing from this install.'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-asr-'));
  const outs = wavs.map((_, i) => path.join(dir, `out${i}`));
  let files;
  try {
    files = engineFiles([model, ...wavs, ...outs]);
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    return Promise.reject(e);
  }
  const args = buildArgs({ model: files.arg(model), wav: wavs.map(files.arg), outBase: outs.map(files.arg), language, prompt, greedy });
  return new Promise((resolve, reject) => {
    // Tests point H_CLIP_WHISPER at a stand-in script; run it with the app's own Node.
    const child = exe.endsWith('.js')
      ? spawn(process.execPath, [exe, ...args], { windowsHide: true, cwd: files.cwd, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
      : spawn(exe, args, { windowsHide: true, cwd: files.cwd });
    let log = '';
    // Progress = finished files + how far into the current one. A piece under 30 s is
    // heard in one window, and the engine prints no progress line for it at all, so
    // finished files are counted from the JSON it writes when each one is done.
    let done = 0;
    let within = 0;
    let shown = -1;
    const report = () => {
      const p = Math.min(1, (done + within) / wavs.length);
      if (p > shown) {
        shown = p;
        if (onProgress) onProgress(p);
      }
    };
    const poll = setInterval(() => {
      let n = done;
      while (n < outs.length && fs.existsSync(outs[n] + '.json')) n++;
      if (n > done) {
        done = n;
        within = 0;
        report();
      }
    }, 500);
    const abort = () => child.kill('SIGKILL');
    if (signal) {
      if (signal.aborted) abort();
      signal.addEventListener('abort', abort, { once: true });
    }
    const onData = (d) => {
      const s = d.toString();
      log = (log + s).slice(-12000);
      const re = /progress\s*=\s*(\d+)%/g;
      let m;
      while ((m = re.exec(s))) {
        within = Math.min(0.99, Number(m[1]) / 100);
        report();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => {
      clearInterval(poll);
      fs.rmSync(dir, { recursive: true, force: true });
      reject(e);
    });
    child.on('close', (code) => {
      clearInterval(poll);
      if (signal) signal.removeEventListener('abort', abort);
      try {
        if (signal && signal.aborted) return reject(Object.assign(new Error('Cancelled'), { cancelled: true }));
        if (code !== 0) {
          // The screen says it in plain words; the engine's own last lines go to the log.
          console.error(`whisper-cli exit ${code}:\n${log.trim().split('\n').slice(-12).join('\n')}`);
          return reject(new Error(`Speech engine failed (code ${code})`));
        }
        done = wavs.length;
        within = 0;
        report();
        resolve(outs.map((o, i) => {
          const parsed = parseWhisperJson(JSON.parse(fs.readFileSync(o + '.json', 'utf8')));
          const off = offsets[i] || 0;
          return { language: parsed.language || language || 'auto', words: off ? parsed.words.map((w) => ({ ...w, s: w.s + off, e: w.e + off })) : parsed.words };
        }));
      } catch (e) {
        reject(e);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}

// One WAV, heard in one go (a clip, or anything under a minute).
async function transcribeWav(wav, { offset = 0, ...opts } = {}) {
  const [r] = await runEngine([wav], { ...opts, offsets: [offset] });
  return r;
}

// ---- long audio in pieces ----
// On long recordings the accurate model, heard in one go, dropped about a
// fifth of the words of a 15-minute Arabic programme (40% wrong, against 31%
// on the same speech in short pieces). So long audio is cut at its quietest
// moments into pieces of at most 28 seconds, and each piece is heard on its own.

// 16-bit mono PCM samples and rate from a WAV that ffmpeg wrote.
function readWav(file) {
  const buf = fs.readFileSync(file);
  let rate = 16000;
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') rate = buf.readUInt32LE(off + 12);
    if (id === 'data') return { rate, pcm: buf.subarray(off + 8, Math.min(buf.length, off + 8 + size)) };
    off += 8 + size + (size % 2);
  }
  throw new Error('Unreadable audio');
}

function writeWav(file, pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, pcm]));
}

// Cut points (seconds): each piece is min..max long and ends in the quietest
// 0.2 seconds of that stretch, so cuts land between words where possible.
function planPieces(pcm, rate, { min = 12, max = 28 } = {}) {
  const frame = Math.round(rate * 0.02);
  const n = Math.floor(pcm.length / 2 / frame);
  const energy = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    for (let k = f * frame; k < (f + 1) * frame; k++) {
      const v = pcm.readInt16LE(k * 2);
      sum += v * v;
    }
    energy[f] = sum / frame;
  }
  const total = n * 0.02;
  const cuts = [];
  let start = 0;
  // The last piece may run 1.5 s over, so it never ends as a tiny scrap;
  // the engine hears up to 30 s in one window.
  while (total - start > max + 1.5) {
    let best = -1;
    let bestE = Infinity;
    for (let f = Math.floor((start + min) / 0.02); f <= Math.floor((start + max) / 0.02) - 10; f++) {
      let e = 0;
      for (let k = 0; k < 10; k++) e += energy[f + k];
      if (e < bestE) {
        bestE = e;
        best = f;
      }
    }
    const cut = best < 0 ? start + max : (best + 5) * 0.02;
    cuts.push(cut);
    start = cut;
  }
  const pieces = [];
  let a = 0;
  for (const c of [...cuts, total]) {
    pieces.push({ start: a, end: c });
    a = c;
  }
  return pieces;
}

async function transcribeLong(wav, { onProgress, signal, ...opts } = {}) {
  const { rate, pcm } = readWav(wav);
  const seconds = pcm.length / 2 / rate;
  if (seconds <= 40) return transcribeWav(wav, { onProgress, signal, ...opts });
  const pieces = planPieces(pcm, rate);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-pieces-'));
  try {
    const files = pieces.map((p, i) => {
      const f = path.join(dir, `p${String(i).padStart(5, '0')}.wav`);
      const a = Math.floor(p.start * rate) * 2;
      const b = Math.min(pcm.length, Math.floor(p.end * rate) * 2);
      writeWav(f, pcm.subarray(a, b), rate);
      return f;
    });
    // Runs of 60 pieces keep the command line short on Windows; the model
    // loads once per run.
    const out = [];
    const BATCH = 60;
    for (let b = 0; b < files.length; b += BATCH) {
      const part = await runEngine(files.slice(b, b + BATCH), {
        ...opts,
        signal,
        offsets: pieces.slice(b, b + BATCH).map((p) => p.start),
        onProgress: (p) => onProgress && onProgress((b + p * Math.min(BATCH, files.length - b)) / files.length),
      });
      out.push(...part);
    }
    const words = out.flatMap((r) => r.words);
    // The language most pieces were heard in.
    const tally = {};
    for (const r of out) if (r.words.length) tally[r.language] = (tally[r.language] || 0) + r.words.length;
    const language = Object.keys(tally).sort((x, y) => tally[y] - tally[x])[0] || opts.language || 'auto';
    return { words, language };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Whole video: audio first (5% of the bar), then speech (95%).
async function transcribeVideo(input, { model, language, greedy, duration, onProgress, signal } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-wav-'));
  const wav = path.join(dir, 'audio.wav');
  try {
    await extractAudio(input, wav, { signal, duration, onProgress: (p) => onProgress && onProgress(0.05 * p, 'audio') });
    // The loudness, kept with the project, sets clip edges in the quiet between words.
    const { rate, pcm } = readWav(wav);
    const level = measureLevel(pcm, rate);
    const r = await transcribeLong(wav, { model, language, greedy, signal, onProgress: (p) => onProgress && onProgress(0.05 + 0.95 * p, 'speech') });
    return { ...r, level };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { transcribeVideo, transcribeWav, transcribeLong, planPieces, readWav, writeWav, extractAudio, buildArgs, threads };
