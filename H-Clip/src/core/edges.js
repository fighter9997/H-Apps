'use strict';

// Where a clip starts and ends, so it never starts or stops inside a word.
//
// The speech engine's word times are close but not exact: a word's start can
// be late, its end early, and two models can time the same word differently
// (the fast model finds the moments, the accurate one writes the captions).
// A clip cut exactly at those times can lose the start of its first word or
// the end of its last one. So each edge goes to the quietest moment of the
// sound itself in the gap next to the word, measured on the video's audio.

const { sentences, END_PUNCT } = require('./transcript');

const FRAME = 0.02; // seconds per loudness value
const LEAD = 0.8; // how far before the first word a start may move
const TAIL = 0.5; // how far after the last word an end may move
const FALLBACK = 0.2; // the margin used when the loudness is not known
const SLACK = 0.15; // how far into a word's timed start or end a cut may go:
// the engine's times can be early or late by this much. Never past the
// word's middle, so it stays in (or out of) the clip it belongs to.
const REACH = 1.5; // how far a cut may move to find a real pause when there is
// none close by: the engine can time a sentence's last word half a second
// before it is said. Never past the middle of the word before or after.
const DIP = 15; // a real pause is this many dB below the word's own sound

// Loudness of 16-bit mono PCM, one value per 20 ms, in dB (0..96), kept with a
// project as base64 so the edges of later clips can be set from it too.
function measureLevel(pcm, rate) {
  const frame = Math.max(1, Math.round(rate * FRAME));
  const n = Math.floor(pcm.length / 2 / frame);
  const out = Buffer.alloc(n);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    for (let k = f * frame; k < (f + 1) * frame; k++) {
      const v = pcm.readInt16LE(k * 2);
      sum += v * v;
    }
    out[f] = Math.max(0, Math.min(96, Math.round(10 * Math.log10(sum / frame + 1))));
  }
  return out.toString('base64');
}

function decodeLevel(level) {
  if (!level) return null;
  if (typeof level === 'string') {
    const b = Buffer.from(level, 'base64');
    return b.length ? b : null;
  }
  return level.length ? level : null;
}

// The quietest moment of the sound between a and b (seconds), or null when
// the stretch is too short to measure. Of the quiet spots (within 3 dB of
// the quietest 60 ms) the one closest to the word wins: nearWord 'end' (a
// start cut, the word is at b) or 'start' (an end cut, the word is at a).
// Even where words run into each other, the dip between them is the place.
// It also says whether that spot is a real pause: DIP dB below the loudest
// sound of the word w and the stretch.
function quietSpot(lv, a, b, nearWord, w) {
  if (!lv || !(b > a)) return null;
  const fa = Math.max(0, Math.ceil(a / FRAME));
  const fb = Math.min(lv.length, Math.floor(b / FRAME));
  if (fb - fa < 1) return null;
  const width = Math.min(3, fb - fa);
  const avg = [];
  for (let f = fa; f + width <= fb; f++) {
    let sum = 0;
    for (let k = 0; k < width; k++) sum += lv[f + k];
    avg.push(sum / width);
  }
  const min = Math.min(...avg);
  const order = avg.map((_, k) => k);
  if (nearWord === 'end') order.reverse();
  const k = order.find((x) => avg[x] <= min + 3);
  let loud = Math.max(...avg);
  for (let f = Math.max(0, Math.floor(w.s / FRAME)); f < Math.min(lv.length, Math.ceil(w.e / FRAME)); f++) loud = Math.max(loud, lv[f]);
  return { t: (fa + k + width / 2) * FRAME, pause: avg[k] <= loud - DIP };
}

// The cut in the first of these stretches that holds a real pause; else the
// quietest spot of the last one that could be measured.
function bestCut(lv, spans, nearWord, w) {
  let last = null;
  for (const [a, b] of spans) {
    const q = quietSpot(lv, a, b, nearWord, w);
    if (!q) continue;
    if (q.pause) return q.t;
    last = q;
  }
  return last ? last.t : null;
}

const mid = (w) => (w.s + w.e) / 2;
const round = (x) => Math.round(x * 1000) / 1000;

// The word a clip edge at time t belongs to. exact: t is one of these words'
// own times, so the word that starts (for a start) or ends (for an end) right
// at t. Otherwise t came from another timing of the same speech: the word t
// falls inside is kept whole, unless it ends the sentence before (for a
// start) or starts the sentence after (for an end); else the first word after
// t / the last word before t.
const AT = 0.011; // times are kept to 0.01 s
const endsSentence = (w) => END_PUNCT.test(w.w);
function firstWordAt(words, t, exact) {
  if (exact) {
    const k = words.findIndex((w) => Math.abs(w.s - t) < AT);
    if (k >= 0) return k;
  }
  for (let i = 0; i < words.length; i++) {
    if (words[i].e <= t) continue;
    if (words[i].s < t && endsSentence(words[i]) && words[i + 1]) return i + 1;
    return i;
  }
  return -1;
}
function lastWordAt(words, t, exact) {
  if (exact) {
    for (let i = words.length - 1; i >= 0; i--) if (Math.abs(words[i].e - t) < AT) return i;
  }
  for (let i = words.length - 1; i >= 0; i--) {
    if (words[i].s >= t) continue;
    if (words[i].e > t && i > 0 && endsSentence(words[i - 1])) return i - 1;
    return i;
  }
  return -1;
}

// The start cut for a clip whose first word is words[i]: in the quiet before
// it, or where the sound dips between it and the word before.
function cutBefore(words, lv, i) {
  const w = words[i];
  const prev = words[i - 1];
  const bound = prev ? Math.max(mid(prev), Math.min(prev.e, w.s) - SLACK) : 0;
  const lo = Math.max(0, w.s - LEAD, bound);
  const hi = Math.max(lo, Math.min(w.s + SLACK, mid(w)));
  // A pause before the word as timed; else one a little into it; else
  // further back.
  const far = Math.max(0, w.s - REACH, bound);
  const q = bestCut(lv, [[lo, Math.min(w.s, hi)], [lo, hi], [far, hi]], 'end', w);
  if (q !== null) return round(q);
  // No loudness kept (older projects): a small margin, but never into the
  // word before as it is timed.
  const floor = prev ? Math.max(lo, Math.min(prev.e, w.s)) : lo;
  return round(Math.min(w.s, Math.max(floor, w.s - FALLBACK)));
}

// The end cut for a clip whose last word is words[j]: in the quiet after it,
// or where the sound dips between it and the word after.
function cutAfter(words, lv, j, duration) {
  const w = words[j];
  const next = words[j + 1];
  const bound = next ? Math.min(mid(next), Math.max(next.s, w.e) + SLACK) : Infinity;
  const hi = Math.max(w.e, Math.min(duration || Infinity, w.e + TAIL, bound));
  const lo = Math.min(w.e, Math.max(w.e - SLACK, mid(w)));
  const far = Math.max(w.e, Math.min(duration || Infinity, w.e + REACH, bound));
  const q = bestCut(lv, [[Math.max(lo, w.e), hi], [lo, hi], [lo, far]], 'start', w);
  if (q !== null) return round(q);
  const ceil = next ? Math.min(hi, Math.max(next.s, w.e)) : hi;
  return round(Math.max(w.e, Math.min(ceil, w.e + FALLBACK)));
}

function withEdges(clip, words, lv, i, j, duration) {
  const start = cutBefore(words, lv, i);
  const end = cutAfter(words, lv, j, duration);
  return { ...clip, start, end, duration: Math.round((end - start) * 10) / 10 };
}

// Sets a clip's start and end from its first and last words. start and end
// are word times: of these words (exact, the default), or of another model's
// timing of the same speech (exact false, after the captions were heard
// again with the accurate model).
function fitClip(clip, words, level, duration, { exact = true } = {}) {
  if (!words || !words.length) return clip;
  const i = firstWordAt(words, Number(clip.start) || 0, exact);
  const j = lastWordAt(words, Number(clip.end) || 0, exact);
  if (i < 0 || j < 0 || j < i) return clip;
  return withEdges(clip, words, decodeLevel(level), i, j, duration);
}

// The first and last word (indexes) of a clip whose edges are already set.
function clipWords(words, start, end) {
  let i = -1;
  let j = -1;
  for (let k = 0; k < words.length; k++) {
    const m = (words[k].s + words[k].e) / 2;
    if (m < start || m > end) continue;
    if (i < 0) i = k;
    j = k;
  }
  return { i, j };
}

// Moves one edge of a clip by one sentence and sets the new edge in the quiet
// next to its word. which: 's-' start earlier, 's+' start later, 'e-' end
// earlier, 'e+' end later. A clip stays at least 3 seconds long.
function nudgeClip(clip, words, level, duration, which) {
  if (!words || !words.length) return clip;
  let { i, j } = clipWords(words, clip.start, clip.end);
  if (i < 0) return clip;
  const sents = sentences(words);
  const starts = sents.map((s) => s.from);
  const ends = sents.map((s) => s.to);
  const longEnough = (a, b) => words[b].e - words[a].s >= 3;
  if (which === 's-') {
    const k = starts.filter((x) => x < i).pop();
    if (k !== undefined) i = k;
  } else if (which === 's+') {
    const k = starts.find((x) => x > i && x <= j && longEnough(x, j));
    if (k !== undefined) i = k;
  } else if (which === 'e-') {
    const k = ends.filter((x) => x < j && x >= i && longEnough(i, x)).pop();
    if (k !== undefined) j = k;
  } else if (which === 'e+') {
    const k = ends.find((x) => x > j);
    if (k !== undefined) j = k;
  }
  return withEdges(clip, words, decodeLevel(level), i, j, duration);
}

// Projects saved with this mark have their clip edges set by fitClip.
const EDGES = 1;

// A project saved before EDGES (H! Clip 1.0.x) has clips cut at its words'
// own times: set their edges now, from the words alone (it kept no loudness).
function upgradeProject(p) {
  if (!p || p.edges === EDGES || !Array.isArray(p.clips) || !Array.isArray(p.words)) return p;
  return { ...p, edges: EDGES, clips: p.clips.map((c) => fitClip(c, p.words, p.level, p.duration)) };
}

module.exports = { measureLevel, decodeLevel, fitClip, nudgeClip, clipWords, upgradeProject, EDGES, FRAME };
