'use strict';

const { spawn } = require('node:child_process');

function unpacked(p) {
  // Inside a packaged app the binaries live next to the archive, not in it.
  return p ? p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1') : p;
}

function ffmpegPath() {
  if (process.env.H_REFRAME_FFMPEG) return process.env.H_REFRAME_FFMPEG;
  return unpacked(require('ffmpeg-static'));
}

function ffprobePath() {
  if (process.env.H_REFRAME_FFPROBE) return process.env.H_REFRAME_FFPROBE;
  // A native build for each system, including Apple silicon, so no Rosetta.
  return unpacked(require('@ffprobe-installer/ffprobe').path);
}

// Runs ffmpeg. onProgress gets seconds of output written so far.
// Resolves on exit 0, rejects with the last lines of ffmpeg's log otherwise.
function runFfmpeg(args, { cwd, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const full = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...args];
    const child = spawn(ffmpegPath(), full, { cwd, windowsHide: true });
    let log = '';
    let buf = '';
    const abort = () => child.kill('SIGKILL');
    if (signal) {
      if (signal.aborted) abort();
      signal.addEventListener('abort', abort, { once: true });
    }
    child.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const m = /^out_time_us=(\d+)/.exec(line) || /^out_time_ms=(\d+)/.exec(line);
        if (m && onProgress) onProgress(Number(m[1]) / 1e6);
      }
    });
    child.stderr.on('data', (d) => {
      log += d.toString();
      if (log.length > 20000) log = log.slice(-10000);
    });
    child.on('error', (e) => reject(e));
    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', abort);
      if (signal && signal.aborted) return reject(Object.assign(new Error('Cancelled'), { cancelled: true }));
      if (code === 0) return resolve();
      const tail = log.trim().split('\n').slice(-8).join('\n');
      reject(new Error(`ffmpeg failed (code ${code}):\n${tail}`));
    });
  });
}

// Whether this ffmpeg has the filters for turning HDR into normal colours
// (zscale needs the zimg library, which not every build has). Checked once.
let sdrFilters = null;
function hasSdrFilters() {
  if (!sdrFilters) {
    sdrFilters = new Promise((resolve) => {
      let out = '';
      const child = spawn(ffmpegPath(), ['-hide_banner', '-filters'], { windowsHide: true });
      child.stdout.on('data', (d) => (out += d));
      child.on('error', () => resolve(false));
      child.on('close', () => resolve(/\szscale\s/.test(out) && /\stonemap\s/.test(out)));
    });
  }
  return sdrFilters;
}

async function probe(file) {
  const info = await probeOnly(file);
  // Webm/mkv written as a stream (screen recorders, browsers) carry no length
  // in their header, so read through the file once to find where it ends.
  if (!(info.duration > 0)) info.duration = await measureDuration(file);
  if (!(info.duration > 0)) throw new Error('Could not tell how long this video is');
  info.toSdr = Boolean(info.hdr) && (await hasSdrFilters());
  return info;
}

// Copies the video and sound to nowhere and keeps the last time reached.
// No decoding, so this is quick even for long files.
async function measureDuration(file) {
  let end = 0;
  await runFfmpeg(['-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-f', 'null', '-'], {
    onProgress: (s) => {
      if (s > end) end = s;
    },
  });
  return end;
}

function probeOnly(file) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file];
    const child = spawn(ffprobePath(), args, { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim() || `ffprobe failed (code ${code})`));
      try {
        resolve(summarize(JSON.parse(out)));
      } catch (e) {
        reject(e);
      }
    });
  });
}

function parseRate(r) {
  if (!r || typeof r !== 'string') return 0;
  const [a, b] = r.split('/').map(Number);
  if (!b) return a || 0;
  return a / b;
}

// Keeps what the app needs. Width and height are as shown on screen,
// so a phone video recorded sideways with a rotation flag counts as tall.
function summarize(j) {
  const streams = j.streams || [];
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  if (!v) throw new Error('No video track in this file');
  const a = streams.find((s) => s.codec_type === 'audio');
  let rotation = 0;
  if (v.tags && v.tags.rotate) rotation = Number(v.tags.rotate);
  for (const sd of v.side_data_list || []) if (sd.rotation !== undefined) rotation = Number(sd.rotation);
  const sideways = Math.abs(rotation) % 180 === 90;
  const width = sideways ? v.height : v.width;
  const height = sideways ? v.width : v.height;
  const duration = Number((j.format && j.format.duration) || v.duration || 0);
  const fps = parseRate(v.avg_frame_rate) || parseRate(v.r_frame_rate);
  const hdr = { 'arib-std-b67': 'hlg', smpte2084: 'pq' }[v.color_transfer] || null;
  return { width, height, duration, fps, hasAudio: Boolean(a), videoCodec: v.codec_name, audioCodec: a ? a.codec_name : null, hdr };
}

module.exports = { runFfmpeg, probe, summarize, ffmpegPath, ffprobePath, unpacked, hasSdrFilters };
