'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { getPlatform } = require('./presets');
const { videoFilter } = require('./filters');
const { captionsToAss, shiftCues, titleToAss, cuesToSrt, cutText } = require('./captions');

const FONTS_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');

function safeName(name) {
  const cleaned = String(name || 'video')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return cutText(cleaned || 'video', 80).replace(/[. ]+$/, '') || 'video';
}

function uniquePath(dir, base, ext, taken) {
  let p = path.join(dir, `${base}${ext}`);
  let n = 2;
  while (fs.existsSync(p) || taken.has(p)) p = path.join(dir, `${base} (${n++})${ext}`);
  taken.add(p);
  return p;
}

// Splits [start, end) into parts no longer than max seconds.
// A last part shorter than 1 second is folded into the one before it.
function splitRange(start, end, max) {
  const parts = [];
  if (!max || end - start <= max) return [{ start, end }];
  for (let s = start; s < end - 1e-6; s += max) parts.push({ start: s, end: Math.min(end, s + max) });
  const last = parts[parts.length - 1];
  if (parts.length > 1 && last.end - last.start < 1) {
    parts.pop();
    parts[parts.length - 1].end = end;
  }
  return parts;
}

function encodeArgs(info, preset = 'medium') {
  const a = ['-c:v', 'libx264', '-preset', preset, '-crf', '20', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  if (info.hasAudio) a.push('-map', '0:a:0', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2');
  else a.push('-an');
  return a;
}

// Over 60 fps is made 60. A rate measured from the frames (browser recordings,
// whose header says 1000) is set as it is, or ffmpeg would fill 1000 fps.
function outFps(info) {
  if (info.fps > 60.5) return 60;
  if (info.fpsMeasured && info.fps > 0) return Math.max(1, Math.round(info.fps));
  return undefined;
}

// Builds the list of ffmpeg runs for one export. Nothing runs here.
// opts: { input, info, platforms[], framing, focusX, focusY, trimStart, trimEnd,
//         cues (array or null), captionSize, writeSrt, thumbnail: { time, title } | null,
//         outDir, baseName }
function planExport(opts) {
  const { input, info, outDir } = opts;
  if (!input || !info) throw new Error('No video chosen');
  if (!outDir) throw new Error('No output folder chosen');
  const platforms = (opts.platforms || []).map(getPlatform);
  if (!platforms.length) throw new Error('Pick at least one platform');
  const dur = info.duration;
  const start = Math.max(0, Number(opts.trimStart) || 0);
  const end = Math.min(dur, opts.trimEnd ? Number(opts.trimEnd) : dur);
  if (!(end - start >= 0.5)) throw new Error('The trimmed video must be at least half a second long');
  const base = safeName(opts.baseName || path.parse(input).name);
  const taken = new Set();
  const jobs = [];

  for (const p of platforms) {
    const parts = splitRange(start, end, p.maxSeconds);
    parts.forEach((part, i) => {
      const len = part.end - part.start;
      const label = p.file + (parts.length > 1 ? ` part ${i + 1}` : '');
      const output = uniquePath(outDir, safeName(`${base} - ${label}`), '.mp4', taken);
      let filter = videoFilter({ width: p.width, height: p.height, framing: opts.framing, focusX: opts.focusX, focusY: opts.focusY, fps: outFps(info), hdr: info.toSdr, colors: info.colors });
      const files = {};
      const cues = opts.cues && opts.cues.length ? shiftCues(opts.cues, part.start, len) : [];
      if (cues.length) {
        files['captions.ass'] = captionsToAss(cues, p, { size: opts.captionSize });
        filter = filter.replace(/\[v\]$/, ',subtitles=captions.ass:fontsdir=fonts[v]');
      }
      const args = ['-ss', part.start.toFixed(3), '-i', input, '-t', len.toFixed(3), '-filter_complex', filter, '-map', '[v]', ...encodeArgs(info, opts.preset), output];
      jobs.push({ kind: 'video', platform: p.id, label, part: parts.length > 1 ? i + 1 : null, duration: len, output, args, files });
    });
    if (opts.writeSrt && opts.cues && opts.cues.length && parts.length === 1) {
      jobs.push({ kind: 'srt', platform: p.id, output: uniquePath(outDir, safeName(`${base} - ${p.file}`), '.srt', taken), text: cuesToSrt(shiftCues(opts.cues, start, end - start)) });
    }
  }

  if (opts.thumbnail) {
    const seen = new Set();
    const t = Math.min(Math.max(start, Number(opts.thumbnail.time) || start), Math.max(start, end - 0.05));
    for (const p of platforms) {
      if (seen.has(p.ratio)) continue;
      seen.add(p.ratio);
      const shape = p.ratio === '16:9' ? { ...p, width: 1280, height: 720 } : p;
      const output = uniquePath(outDir, `${base} - thumbnail ${p.ratio.replace(':', 'x')}`, '.jpg', taken);
      let filter = videoFilter({ width: shape.width, height: shape.height, framing: opts.framing, focusX: opts.focusX, focusY: opts.focusY, hdr: info.toSdr, colors: info.colors });
      const files = {};
      if (opts.thumbnail.title && opts.thumbnail.title.trim()) {
        files['title.ass'] = titleToAss(opts.thumbnail.title.trim(), shape);
        filter = filter.replace(/\[v\]$/, ',subtitles=title.ass:fontsdir=fonts[v]');
      }
      const args = ['-ss', t.toFixed(3), '-i', input, '-filter_complex', filter, '-map', '[v]', '-frames:v', '1', '-q:v', '2', output];
      jobs.push({ kind: 'thumbnail', platform: p.id, ratio: p.ratio, duration: 0, output, args, files });
    }
  }
  return jobs;
}

// One still frame for the on-screen preview, at half size.
function planPreview({ input, info, platform, framing, focusX, focusY, time, cues, captionSize, output }) {
  const p = getPlatform(platform);
  const half = { ...p, width: 2 * Math.round(p.width / 4), height: 2 * Math.round(p.height / 4) };
  let filter = videoFilter({ width: half.width, height: half.height, framing, focusX, focusY, hdr: info.toSdr, colors: info.colors });
  const files = {};
  const t = Math.min(Math.max(0, Number(time) || 0), Math.max(0, info.duration - 0.05));
  const near = (cues || []).filter((c) => c.end > t).slice(0, 1);
  if (near.length) {
    const c = near[0];
    const show = [{ start: 0, end: 10, text: c.text }];
    files['captions.ass'] = captionsToAss(show, half, { size: captionSize });
    filter = filter.replace(/\[v\]$/, ',subtitles=captions.ass:fontsdir=fonts[v]');
  }
  return { args: ['-ss', t.toFixed(3), '-i', input, '-filter_complex', filter, '-map', '[v]', '-frames:v', '1', output], files };
}

module.exports = { planExport, planPreview, splitRange, safeName, FONTS_DIR };
