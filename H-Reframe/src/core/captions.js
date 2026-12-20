'use strict';

const { captionLayout } = require('./presets');

// Reads SRT or WebVTT text into cues: { start, end, text } in seconds.
function parseTime(t) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/.exec(t.trim());
  if (!m) return NaN;
  const [, h = '0', mi, s, ms] = m;
  return Number(h) * 3600 + Number(mi) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
}

function parseSubtitles(raw) {
  if (typeof raw !== 'string') throw new Error('Subtitle file is not text');
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i === -1) continue;
    const [a, b] = lines[i].split('-->');
    const start = parseTime(a);
    const end = parseTime(b.trim().split(/\s+/)[0]);
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !body) continue;
    cues.push({ start, end, text: body });
  }
  cues.sort((x, y) => x.start - y.start);
  return cues;
}

// Moves cues onto a part of the video that starts at `offset` and lasts
// `length` seconds, dropping cues outside it and cutting cues at the edges.
function shiftCues(cues, offset, length) {
  const out = [];
  for (const c of cues) {
    const start = Math.max(0, c.start - offset);
    const end = Math.min(length, c.end - offset);
    if (end - start > 0.05) out.push({ start, end, text: c.text });
  }
  return out;
}

function assTime(sec) {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

function assEscape(t) {
  return String(t)
    .replace(/\\/g, '\u29F5')
    .replace(/\{/g, '\uFF5B')
    .replace(/\}/g, '\uFF5D')
    .replace(/\n/g, '\\N');
}

const FONT_NAME = 'Noto Sans Arabic';

function header(width, height, styles) {
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
}

// size: 'small' | 'medium' | 'large'
function captionsToAss(cues, platform, { size = 'medium' } = {}) {
  const l = captionLayout(platform);
  const scale = size === 'small' ? 0.8 : size === 'large' ? 1.25 : 1;
  const fs = Math.round(l.fontSize * scale);
  const style = `Style: Cap,${FONT_NAME},${fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(fs / 16))},${Math.max(1, Math.round(fs / 30))},2,${l.marginH},${l.marginH},${l.marginV},1`;
  const lines = header(platform.width, platform.height, [style]);
  for (const c of cues) {
    lines.push(`Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Cap,,0,0,0,,${assEscape(c.text)}`);
  }
  return lines.join('\n') + '\n';
}

// A big title for a thumbnail, centred near the top third.
function titleToAss(title, platform) {
  const fs = Math.round(Math.min(platform.width, platform.height) * 0.14);
  const mh = Math.round(platform.width * 0.07);
  const mv = Math.round(platform.height * 0.08);
  const style = `Style: Title,${FONT_NAME},${fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,1,${Math.max(3, Math.round(fs / 12))},${Math.max(2, Math.round(fs / 20))},8,${mh},${mh},${mv},1`;
  const lines = header(platform.width, platform.height, [style]);
  lines.push(`Dialogue: 0,0:00:00.00,9:59:59.00,Title,,0,0,0,,${assEscape(title)}`);
  return lines.join('\n') + '\n';
}

function cuesToSrt(cues) {
  const t = (sec) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
  };
  return cues.map((c, i) => `${i + 1}\n${t(c.start)} --> ${t(c.end)}\n${c.text}\n`).join('\n');
}

module.exports = { parseSubtitles, shiftCues, captionsToAss, titleToAss, cuesToSrt, assTime, FONT_NAME };
