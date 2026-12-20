'use strict';

// Turns whisper.cpp output into words with times, sentences and plain text.
// whisper-cli is run with "-ml 1 -sow -oj", so each JSON segment is one word.

const SPECIAL = /^\s*\[_?[A-Z_]+[^\]]*\]\s*$/; // [_BEG_], [_TT_120], [BLANK_AUDIO] ...
const END_PUNCT = /[.!?؟…。]["'»”)\]]*$/;
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Lines whisper is known to invent over music or silence (from subtitle sites
// in its training data). Dropped only when they make up a whole sentence.
const HALLUCINATIONS = [
  /ترجمة\s*نانسي\s*قنقر/,
  /اشتركوا?\s*(في|ب)\s*القناة/,
  /لا\s*تنسوا\s*(الاشتراك|لايك)/,
  /شكرا\s*(لكم\s*)?على\s*المشاهدة/,
  /subtitles?\s*by\s*the\s*amara\.org\s*community/i,
  /thanks?\s*(you\s*)?for\s*watching/i,
  /please\s*subscribe/i,
];

function isHallucination(text) {
  const t = String(text).trim();
  return t.length > 0 && t.length < 80 && HALLUCINATIONS.some((r) => r.test(t));
}

function round(x) {
  return Math.round(x * 1000) / 1000;
}

// whisper JSON (as text or parsed) -> { language, words: [{ w, s, e }] }
function parseWhisperJson(input) {
  const js = typeof input === 'string' ? JSON.parse(input) : input;
  const segs = Array.isArray(js && js.transcription) ? js.transcription : [];
  const language = (js && js.result && js.result.language) || null;
  const words = [];
  for (const seg of segs) {
    const raw = String(seg.text || '').replace(/\uFFFD/g, '');
    if (!raw.trim() || SPECIAL.test(raw)) continue;
    const s = Number(seg.offsets && seg.offsets.from) / 1000;
    const e = Number(seg.offsets && seg.offsets.to) / 1000;
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    // A segment can hold more than one word; share its time by length.
    const parts = raw.trim().split(/\s+/).filter(Boolean);
    const total = parts.reduce((n, p) => n + p.length, 0) || 1;
    let t = s;
    for (const p of parts) {
      const d = ((e - s) * p.length) / total;
      words.push({ w: p, s: round(t), e: round(t + d) });
      t += d;
    }
  }
  return { language, words: cleanWords(words) };
}

// Fixes times that go backwards, drops empty words and whole invented lines.
function cleanWords(words) {
  const out = [];
  let last = 0;
  for (const w of words) {
    if (!w || !String(w.w || '').trim()) continue;
    const s = Math.max(Number(w.s) || 0, last);
    const e = Math.max(Number(w.e) || 0, s + 0.04);
    out.push({ w: String(w.w).trim(), s, e });
    last = s;
  }
  const bad = new Set();
  for (const st of sentences(out)) if (isHallucination(st.text)) for (let i = st.from; i <= st.to; i++) bad.add(i);
  return bad.size ? out.filter((_, i) => !bad.has(i)) : out;
}

// Groups words into sentences ending on . ! ? ؟ or a long pause, capped at maxLen seconds.
function sentences(words, { maxLen = 30, pause = 1.2 } = {}) {
  const out = [];
  let from = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    const end = END_PUNCT.test(w.w) || !next || next.s - w.e >= pause || w.e - words[from].s >= maxLen;
    if (end) {
      const ws = words.slice(from, i + 1);
      out.push({ id: out.length, from, to: i, start: ws[0].s, end: w.e, text: ws.map((x) => x.w).join(' ') });
      from = i + 1;
    }
  }
  return out;
}

function isArabic(text) {
  return ARABIC.test(String(text));
}

// Words that fall inside [start, end), with times made relative to start.
function wordsBetween(words, start, end) {
  return words
    .filter((w) => w.e > start + 0.02 && w.s < end - 0.02)
    .map((w) => ({ w: w.w, s: round(Math.max(0, w.s - start)), e: round(Math.min(end - start, w.e - start)) }));
}

function plainText(words) {
  return words.map((w) => w.w).join(' ');
}

module.exports = { parseWhisperJson, cleanWords, sentences, isArabic, wordsBetween, plainText, isHallucination, END_PUNCT };
