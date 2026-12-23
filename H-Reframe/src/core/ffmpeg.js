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

// opts.onMeasure(seconds) reports how far the length measuring has got;
// opts.signal cancels it (rejects with err.cancelled).
async function probe(file, { signal, onMeasure } = {}) {
  const info = await probeOnly(file);
  const needLength = !(info.duration > 0);
  // Browser recordings stamp frames to the millisecond, so ffprobe guesses
  // 1000 fps (or none). Exporting at that guess doubles a 30 fps recording to
  // 60 (or ffmpeg fills 1000 fps), so find the real rate from the frames.
  const needFps = !(info.fps > 0 && info.fps <= 60.5);
  if (needLength) {
    // Webm/mkv written as a stream (screen recorders, browsers) carry no length
    // in their header, so read through the file once to find where it ends.
    const m = await measureMedia(file, info.videoIndex, { signal, onMeasure });
    info.duration = m.duration;
    if (needFps && m.fps) Object.assign(info, { fps: m.fps, fpsMeasured: true });
  } else if (needFps) {
    const fps = await sampleFps(file, info.videoIndex, signal);
    if (fps) Object.assign(info, { fps, fpsMeasured: true });
  }
  if (!(info.duration > 0)) throw new Error('Could not tell how long this video is');
  info.toSdr = Boolean(info.hdr) && (await hasSdrFilters());
  return info;
}

function cancelled() {
  return Object.assign(new Error('Cancelled'), { cancelled: true });
}

// Copies the picture and sound to nowhere (no decoding, so it is quick even
// for long files) and lists every packet. The length is where the longer of
// the two ends, as in a normal file's header: ffmpeg's own progress time is
// the shorter one, which cut the end off a recording whose sound or picture
// stops early. A damaged end (a crashed recording) keeps what was read.
function measureMedia(file, videoIndex, { signal, onMeasure } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(cancelled());
    const v = Number.isInteger(videoIndex) ? `0:${videoIndex}` : '0:v:0';
    const args = ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-map', v, '-map', '0:a:0?', '-c', 'copy', '-f', 'framecrc', '-'];
    const child = spawn(ffmpegPath(), args, { windowsHide: true });
    const tb = [];
    const st = [];
    let buf = '';
    let log = '';
    let lastSent = 0;
    let lastSentAt = 0;
    const span = () => {
      let a = Infinity;
      let b = -Infinity;
      for (const x of st) if (x) { a = Math.min(a, x.first); b = Math.max(b, x.end); }
      return b > a ? b - a : 0;
    };
    const line = (l) => {
      if (l.startsWith('#tb ')) {
        const m = /^#tb (\d+): (\d+)\/(\d+)/.exec(l);
        if (m) tb[Number(m[1])] = Number(m[2]) / Number(m[3]);
        return;
      }
      if (l.startsWith('#')) return;
      const f = l.split(',');
      const i = Number(f[0]);
      const pts = Number(f[2]);
      const dur = Number(f[3]);
      if (!tb[i] || !Number.isFinite(pts) || Math.abs(pts) > 9e15) return;
      const t = pts * tb[i];
      const end = t + (dur > 0 ? dur * tb[i] : 0);
      const x = st[i] || (st[i] = { first: t, last: t, end, n: 0, noDur: 0 });
      x.first = Math.min(x.first, t);
      x.last = Math.max(x.last, t);
      x.end = Math.max(x.end, end);
      x.n++;
      if (!(dur > 0)) x.noDur++;
      if (onMeasure) {
        const s = span();
        const now = Date.now();
        if (s > lastSent && ((!lastSent && s >= 1) || now - lastSentAt >= 100)) {
          lastSent = s;
          lastSentAt = now;
          onMeasure(s);
        }
      }
    };
    const abort = () => child.kill('SIGKILL');
    if (signal) signal.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', (d) => {
      buf += d.toString();
      let k;
      while ((k = buf.indexOf('\n')) !== -1) {
        line(buf.slice(0, k).trim());
        buf = buf.slice(k + 1);
      }
    });
    child.stderr.on('data', (d) => {
      log += d.toString();
      if (log.length > 20000) log = log.slice(-10000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', abort);
      if (signal && signal.aborted) return reject(cancelled());
      if (buf.trim()) line(buf.trim());
      // Frames with no duration of their own (Chrome) last about as long as
      // the gap between frames, so the last one is not left out.
      const vid = st[0];
      let fps = 0;
      if (vid && vid.n > 1 && vid.last > vid.first) {
        fps = (vid.n - 1) / (vid.last - vid.first);
        if (vid.noDur) vid.end = Math.max(vid.end, vid.last + 1 / fps);
      }
      const duration = span();
      if (code !== 0 && !(duration > 0)) {
        return reject(new Error(`ffmpeg failed (code ${code}):\n${log.trim().split('\n').slice(-8).join('\n')}`));
      }
      if (onMeasure && duration > lastSent) onMeasure(duration);
      resolve({ duration: Math.round(duration * 1000) / 1000, fps });
    });
  });
}

// Frame rate from the first 10 seconds of frame times. 0 when unsure.
function sampleFps(file, videoIndex, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(cancelled());
    const sel = Number.isInteger(videoIndex) ? String(videoIndex) : 'v:0';
    const args = ['-v', 'error', '-select_streams', sel, '-read_intervals', '%+10', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file];
    const child = spawn(ffprobePath(), args, { windowsHide: true });
    let out = '';
    const abort = () => child.kill('SIGKILL');
    if (signal) signal.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', (d) => {
      if (out.length < 2e6) out += d;
    });
    child.on('error', () => resolve(0));
    child.on('close', () => {
      if (signal) signal.removeEventListener('abort', abort);
      if (signal && signal.aborted) return reject(cancelled());
      const t = out.split('\n').map(Number.parseFloat).filter(Number.isFinite);
      if (t.length < 10) return resolve(0);
      const span = Math.max(...t) - Math.min(...t);
      resolve(span > 0.2 ? (t.length - 1) / span : 0);
    });
  });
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

const PRIMARIES = new Set(['bt709', 'bt470m', 'bt470bg', 'smpte170m', 'smpte240m', 'film', 'bt2020', 'smpte428', 'smpte431', 'smpte432', 'jedec-p22']);
const MATRICES = new Set(['bt709', 'fcc', 'bt470bg', 'smpte170m', 'smpte240m', 'ycgco', 'bt2020nc', 'bt2020c', 'chroma-derived-nc', 'chroma-derived-c', 'ictcp']);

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
  // Colour tags zscale can work with; anything else counts as missing.
  const colors = {
    primaries: PRIMARIES.has(v.color_primaries) ? v.color_primaries : null,
    matrix: MATRICES.has(v.color_space) ? v.color_space : null,
  };
  return { width, height, duration, fps, hasAudio: Boolean(a), videoCodec: v.codec_name, audioCodec: a ? a.codec_name : null, hdr, colors, videoIndex: v.index };
}

module.exports = { runFfmpeg, probe, summarize, ffmpegPath, ffprobePath, unpacked, hasSdrFilters };
