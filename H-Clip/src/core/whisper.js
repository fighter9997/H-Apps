'use strict';

// Speech to text with whisper.cpp, fully on this computer.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { runFfmpeg } = require('./ffmpeg');
const { whisperPath } = require('./engines');
const { parseWhisperJson } = require('./transcript');

// A short Iraqi line as the initial prompt nudges spelling toward the dialect
// (گ, چ, شلون, هواية) instead of formal Arabic. Measured in eval/.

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
function buildArgs({ model, wav, outBase, language, prompt, greedy }) {
  const args = ['-m', model, '-f', wav, '-t', String(threads()), '-l', language || 'auto', '-ml', '1', '-sow', '-oj', '-of', outBase, '-pp', '-np'];
  // -np hides everything but results; -pp brings back the progress lines.
  if (greedy) args.push('-bs', '1', '-bo', '1');
  if (prompt) args.push('--prompt', prompt);
  return args;
}

// Runs whisper-cli on a WAV. onProgress gets 0..1. Resolves with
// { words, language }. offset (seconds) is added to every time.
function transcribeWav(wav, { model, language, prompt, greedy, offset = 0, onProgress, signal } = {}) {
  const exe = whisperPath();
  if (!exe) return Promise.reject(new Error('The speech engine is missing from this install.'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-asr-'));
  const outBase = path.join(dir, 'out');
  const args = buildArgs({ model, wav, outBase, language, prompt, greedy });
  return new Promise((resolve, reject) => {
    // Tests point H_CLIP_WHISPER at a stand-in script; run it with the app's own Node.
    const child = exe.endsWith('.js')
      ? spawn(process.execPath, [exe, ...args], { windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
      : spawn(exe, args, { windowsHide: true });
    let log = '';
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
      while ((m = re.exec(s))) if (onProgress) onProgress(Number(m[1]) / 100);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => {
      fs.rmSync(dir, { recursive: true, force: true });
      reject(e);
    });
    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', abort);
      try {
        if (signal && signal.aborted) return reject(Object.assign(new Error('Cancelled'), { cancelled: true }));
        if (code !== 0) {
          const tail = log.trim().split('\n').slice(-6).join('\n');
          return reject(new Error(`Speech engine failed (code ${code}):\n${tail}`));
        }
        const json = JSON.parse(fs.readFileSync(outBase + '.json', 'utf8'));
        const parsed = parseWhisperJson(json);
        const lang = parsed.language || language || 'auto';
        let words = parsed.words;
        if (offset) words = words.map((w) => ({ ...w, s: w.s + offset, e: w.e + offset }));
        resolve({ words, language: lang });
      } catch (e) {
        reject(e);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}

// Whole video: audio first (5% of the bar), then speech (95%).
async function transcribeVideo(input, { model, language, greedy, duration, onProgress, signal } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-wav-'));
  const wav = path.join(dir, 'audio.wav');
  try {
    await extractAudio(input, wav, { signal, duration, onProgress: (p) => onProgress && onProgress(0.05 * p, 'audio') });
    return await transcribeWav(wav, { model, language, greedy, signal, onProgress: (p) => onProgress && onProgress(0.05 + 0.95 * p, 'speech') });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { transcribeVideo, transcribeWav, extractAudio, buildArgs, threads };
