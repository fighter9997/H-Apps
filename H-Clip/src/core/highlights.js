'use strict';

// Finds moments in a long transcript that work as short vertical clips.
// Works without any AI model: it scores sentence-aligned windows on the
// signals editors look for (a hook up front, a complete thought, lively pace,
// emotion, words that are specific to this moment) and keeps the best ones
// that do not overlap. eval/highlights.py is the same method for testing.

const { sentences: toSentences, END_PUNCT } = require('./transcript');

const DEFAULTS = { min: 20, target: 45, max: 75 };

const HOOK_EN = ['why', 'how', 'what if', 'imagine', 'the truth', 'secret', 'never', 'nobody', 'everyone', 'the problem',
  "here's", 'turns out', 'the reason', 'i realized', 'most people', 'you know what', 'let me tell', 'the biggest',
  'the worst', 'the best', 'mistake', 'stop', 'you have to'];
const HOOK_AR = ['ليش', 'شلون', 'شنو', 'لماذا', 'كيف', 'تخيل', 'تخيلوا', 'السر', 'الحقيقة', 'أبدا', 'ابد', 'محد', 'الكل',
  'المشكلة', 'اكتشفت', 'أغلب الناس', 'اغلب الناس', 'خلي اكلك', 'خليني اكلك', 'أكبر', 'اكبر', 'أسوأ', 'اسوأ', 'أفضل',
  'افضل', 'غلط', 'لازم', 'والله', 'صدق', 'هل تعرف', 'تعرفون'];
const MID_START = /^(and|but|so|because|which|that|or|و|بس|لأن|لان|اللي|او|أو|يعني)(\s|$)/i;

function tokens(t) {
  return String(t).toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
}

function hasHook(first) {
  const f = ` ${first.toLowerCase()} `;
  return HOOK_EN.concat(HOOK_AR).filter((h) => f.includes(` ${h}`) || f.includes(`${h} `));
}

function windows(sents, { min, target, max }) {
  const out = [];
  for (let i = 0; i < sents.length; i++) {
    let best = null;
    for (let j = i; j < sents.length; j++) {
      const d = sents[j].end - sents[i].start;
      if (d > max) break;
      if (d >= min) {
        const cost = Math.abs(d - target);
        if (!best || cost < best.cost) best = { cost, j };
      }
    }
    if (best) out.push([i, best.j]);
  }
  return out;
}

function docFreq(sents) {
  const df = new Map();
  for (const s of sents) for (const t of new Set(tokens(s.text))) df.set(t, (df.get(t) || 0) + 1);
  return { df, n: Math.max(sents.length, 2) };
}

// Returns { score, reasons } for the window of sentences i..j.
function scoreWindow(sents, i, j, df, n) {
  const first = sents[i].text;
  const text = sents.slice(i, j + 1).map((s) => s.text).join(' ');
  const words = tokens(text);
  const dur = sents[j].end - sents[i].start;
  const reasons = [];
  const hooks = hasHook(first);
  let hook = hooks.length;
  if (/[?؟]/.test(first)) {
    hook += 1.5;
    reasons.push('question');
  } else if (hooks.length) reasons.push('hook');
  if (/\d/.test(first)) {
    hook += 0.5;
    reasons.push('number');
  }
  const complete = END_PUNCT.test(sents[j].text) ? 1 : 0;
  if (complete) reasons.push('complete');
  const rate = words.length / Math.max(dur, 1);
  const pace = -Math.abs(rate - 2.6);
  if (pace > -0.6) reasons.push('pace');
  const emo = (text.match(/!/g) || []).length + (text.match(/ه{3,}|haha|laugh/gi) || []).length;
  if (emo) reasons.push('emotion');
  const tf = new Map();
  for (const w of words) tf.set(w, (tf.get(w) || 0) + 1);
  let sal = 0;
  for (const [w, c] of tf) if (w.length > 3) sal += c * Math.log(n / (1 + (df.get(w) || 0)));
  sal /= Math.max(words.length, 1);
  const midStart = MID_START.test(first.trim()) ? 1 : 0;
  const score = 1.2 * hook + 1.0 * complete + 0.4 * pace + 0.6 * emo + 1.5 * sal - 1.0 * midStart;
  return { score, reasons };
}

// A short title from the clip's first sentence.
function titleOf(text, maxChars = 60) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars);
  const sp = cut.lastIndexOf(' ');
  return (sp > 20 ? cut.slice(0, sp) : cut) + '…';
}

// words: [{ w, s, e }] -> [{ start, end, duration, score (0..100), reasons, title, text }]
function findHighlights(words, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const count = Math.max(1, Math.min(30, Number(opts.count) || 8));
  const sents = toSentences(words);
  if (!sents.length) return [];
  const { df, n } = docFreq(sents);
  let scored = windows(sents, cfg).map(([i, j]) => ({ i, j, ...scoreWindow(sents, i, j, df, n) }));
  // A video shorter than the minimum clip: offer it whole.
  if (!scored.length) scored = [{ i: 0, j: sents.length - 1, score: 0, reasons: [] }];
  scored.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const c of scored) {
    if (chosen.some((x) => !(c.j < x.i || c.i > x.j))) continue;
    chosen.push(c);
    if (chosen.length >= count) break;
  }
  const lo = Math.min(...scored.map((c) => c.score));
  const hi = Math.max(...scored.map((c) => c.score));
  return chosen.map((c, rank) => {
    const start = sents[c.i].start;
    const end = sents[c.j].end;
    const text = sents.slice(c.i, c.j + 1).map((s) => s.text).join(' ');
    // 0..100 within this video, so the best moment here reads 90+.
    const rel = hi > lo ? (c.score - lo) / (hi - lo) : 1;
    return {
      id: `c${rank + 1}`,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      duration: Math.round((end - start) * 10) / 10,
      score: Math.round(50 + 49 * rel),
      reasons: c.reasons,
      title: titleOf(sents[c.i].text),
      text,
    };
  });
}

// For smart ranking: the best-scoring window that starts in each 30-second
// stretch, the top `limit` of them. Overlaps are allowed; the language model's
// ratings decide which survive (see pickRated).
function candidatePool(words, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const limit = Math.max(1, Number(opts.limit) || 40);
  const sents = toSentences(words);
  if (!sents.length) return [];
  const { df, n } = docFreq(sents);
  const slots = new Map();
  for (const [i, j] of windows(sents, cfg)) {
    const sc = scoreWindow(sents, i, j, df, n);
    const key = Math.floor(sents[i].start / 30);
    if (!slots.has(key) || sc.score > slots.get(key).score) slots.set(key, { i, j, ...sc });
  }
  const pool = [...slots.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  return pool.map((c, k) => {
    const start = sents[c.i].start;
    const end = sents[c.j].end;
    return {
      id: `p${k + 1}`,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      duration: Math.round((end - start) * 10) / 10,
      heur: c.score,
      reasons: c.reasons,
      title: titleOf(sents[c.i].text),
      text: sents.slice(c.i, c.j + 1).map((s) => s.text).join(' '),
    };
  });
}

// Keeps the best-rated candidates that don't overlap. A candidate the model
// gave no rating to goes after every rated one; ties go to the editor score.
function pickRated(cands, count) {
  const key = (c) => (c.llmScore || 0) + 0.01 * (c.heur || 0);
  const chosen = [];
  for (const c of [...cands].sort((a, b) => key(b) - key(a))) {
    if (chosen.some((x) => !(c.end <= x.start || c.start >= x.end))) continue;
    chosen.push(c);
    if (chosen.length >= count) break;
  }
  return chosen.map((c, rank) => ({
    id: `c${rank + 1}`,
    start: c.start,
    end: c.end,
    duration: c.duration,
    score: c.llmScore ? c.llmScore * 10 : 50,
    reasons: c.reasons,
    title: c.llmTitle || c.title,
    text: c.text,
  }));
}

// Moves a clip's edges to the nearest sentence edges, so a trim never cuts a word.
function snapToSentences(words, start, end) {
  const sents = toSentences(words);
  if (!sents.length) return { start, end };
  const near = (t, key) => sents.reduce((b, s) => (Math.abs(s[key] - t) < Math.abs(b[key] - t) ? s : b))[key];
  const s = near(start, 'start');
  let e = near(end, 'end');
  if (e <= s) e = end;
  return { start: s, end: e };
}

module.exports = { findHighlights, candidatePool, pickRated, snapToSentences, scoreWindow, titleOf, DEFAULTS };
