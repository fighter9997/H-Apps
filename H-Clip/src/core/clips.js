'use strict';

// Plans the ffmpeg runs that turn chosen moments into finished clips:
// cut, reframe to the chosen shape, burn in animated captions, and write a
// cover image and an .srt next to each clip. Nothing runs here.

const fs = require('node:fs');
const path = require('node:path');
const { videoFilter } = require('./filters');
const { captionsToAss, titleToAss, wordsToSrt } = require('./captions');
const { wordsBetween } = require('./transcript');

const FONTS_DIR = path.join(__dirname, '..', '..', 'assets', 'caption-fonts');

const SHAPES = {
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '16:9': { width: 1920, height: 1080 },
};

function shapeOf(id) {
  return SHAPES[id] || SHAPES['9:16'];
}

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
// Windows refuses these as a file name, with or without an extension.
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
const MAX_CHARS = 70;
// Leaves room for " (99) - cover.jpg" inside the 255-byte / 255-unit name limit.
const MAX_BYTES = 200;

const tidy = (s) => s.replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');

// A clip title as a file name on Windows, macOS and Linux: no forbidden
// characters, cut between whole characters (an emoji or a letter with its
// marks is never split), no trailing dot or space, no reserved device name.
function safeName(name) {
  const cleaned = tidy(
    String(name || '')
      .replace(/\p{Cs}/gu, '') // half of a broken emoji
      .replace(/[<>:"/\\|?*\u0000-\u001F\u007F]/g, ' ')
  );
  let out = '';
  let n = 0;
  for (const { segment } of GRAPHEMES.segment(cleaned)) {
    if (n >= MAX_CHARS || Buffer.byteLength(out + segment) > MAX_BYTES) break;
    out += segment;
    n++;
  }
  out = tidy(out) || 'clip';
  // Windows reads the part before the first dot, so "nul.txt" is reserved too.
  const head = out.split('.')[0].trimEnd();
  if (RESERVED.test(head)) out = `${head}_${out.slice(head.length)}`;
  return out;
}

function uniquePath(dir, base, ext, taken) {
  let p = path.join(dir, `${base}${ext}`);
  let n = 2;
  while (fs.existsSync(p) || taken.has(p)) p = path.join(dir, `${base} (${n++})${ext}`);
  taken.add(p);
  return p;
}

function encodeArgs(info, preset = 'medium') {
  const a = ['-c:v', 'libx264', '-preset', preset, '-crf', '20', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  if (info.hasAudio) a.push('-map', '0:a:0', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2');
  else a.push('-an');
  return a;
}

function withSubs(filter, file) {
  return filter.replace(/\[v\]$/, `,ass=${file}:fontsdir=fonts[v]`);
}

// clip: { start, end, title, framing, focusX, focusY }
// opts: { input, info, words, shape, captions: { on, style, position, size, accent } | null,
//         cover, srt, outDir, baseName }
function planClip(clip, opts, taken = new Set()) {
  const { input, info } = opts;
  if (!input || !info) throw new Error('No video chosen');
  const start = Math.max(0, Number(clip.start) || 0);
  const end = Math.min(info.duration || Infinity, Number(clip.end) || 0);
  if (!(end - start >= 1)) throw new Error('A clip must be at least one second long');
  const len = end - start;
  const shape = shapeOf(opts.shape);
  const base = safeName(`${opts.baseName || path.parse(input).name} - ${clip.title || clip.id || 'clip'}`);
  const jobs = [];
  const words = opts.words ? wordsBetween(opts.words, start, end) : [];
  const files = {};
  let filter = videoFilter({ ...shape, framing: clip.framing || 'blur', focusX: clip.focusX, focusY: clip.focusY, fps: info.fps > 60.5 ? 60 : undefined, hdr: info.toSdr });
  if (opts.captions && opts.captions.on !== false && words.length) {
    files['captions.ass'] = captionsToAss(words, shape.width, shape.height, opts.captions);
    filter = withSubs(filter, 'captions.ass');
  }
  const output = uniquePath(opts.outDir, base, '.mp4', taken);
  jobs.push({
    kind: 'video',
    clipId: clip.id,
    duration: len,
    output,
    files,
    args: ['-ss', start.toFixed(3), '-i', input, '-t', len.toFixed(3), '-filter_complex', filter, '-map', '[v]', ...encodeArgs(info, opts.preset), output],
  });
  if (opts.srt && words.length) {
    jobs.push({ kind: 'srt', clipId: clip.id, output: output.replace(/\.mp4$/, '.srt'), text: wordsToSrt(words) });
  }
  if (opts.cover) {
    const t = Math.min(end - 0.05, start + Math.min(1.5, len / 3));
    let cf = videoFilter({ ...shape, framing: clip.framing || 'blur', focusX: clip.focusX, focusY: clip.focusY, hdr: info.toSdr });
    const cfiles = {};
    if (clip.title && String(clip.title).trim()) {
      cfiles['title.ass'] = titleToAss(String(clip.title).trim(), shape.width, shape.height);
      cf = withSubs(cf, 'title.ass');
    }
    jobs.push({
      kind: 'cover',
      clipId: clip.id,
      duration: 0,
      output: output.replace(/\.mp4$/, ' - cover.jpg'),
      files: cfiles,
      args: ['-ss', t.toFixed(3), '-i', input, '-filter_complex', cf, '-map', '[v]', '-frames:v', '1', '-q:v', '2', output.replace(/\.mp4$/, ' - cover.jpg')],
    });
  }
  return jobs;
}

function planClips(clips, opts) {
  const taken = new Set();
  return clips.flatMap((c) => planClip(c, opts, taken));
}

// One still at half size for the editor preview, with the caption page at time t.
function planClipPreview(clip, opts, t, output) {
  const shape = shapeOf(opts.shape);
  const half = { width: 2 * Math.round(shape.width / 4), height: 2 * Math.round(shape.height / 4) };
  const at = Math.min(Math.max(Number(clip.start) || 0, Number(t) || 0), Math.max(0, (opts.info.duration || 0) - 0.05));
  let filter = videoFilter({ ...half, framing: clip.framing || 'blur', focusX: clip.focusX, focusY: clip.focusY, hdr: opts.info.toSdr });
  const files = {};
  if (opts.captions && opts.captions.on !== false && opts.words) {
    const words = wordsBetween(opts.words, at, at + 4);
    if (words.length) {
      files['captions.ass'] = captionsToAss(words, half.width, half.height, opts.captions);
      filter = withSubs(filter, 'captions.ass');
    }
  }
  return { args: ['-ss', at.toFixed(3), '-i', opts.input, '-filter_complex', filter, '-map', '[v]', '-frames:v', '1', '-q:v', '3', output], files };
}

module.exports = { planClip, planClips, planClipPreview, SHAPES, shapeOf, safeName, FONTS_DIR };
