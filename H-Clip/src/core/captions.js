'use strict';

// Animated captions: words are grouped into short "pages" and written as an
// ASS subtitle file that ffmpeg burns in with libass (which shapes Arabic and
// orders right-to-left text correctly). Each style decides how the spoken word
// stands out. All times are seconds from the start of the clip.

const { isArabic, END_PUNCT } = require('./transcript');

const FONTS = {
  // Caption copies in assets/caption-fonts carry the Arabic presentation forms
  // that the bundled libass needs (see tools/add_presentation_forms.py).
  cairo: 'H Clip Cairo Black',
  cairoBold: 'H Clip Cairo ExtraBold',
  kufi: 'Noto Kufi Arabic ExtraBold',
  plex: 'H Clip Sans SemiBold',
  plexBold: 'H Clip Sans Bold',
};

// Colours are #RRGGBB in the app; ASS wants &HAABBGGRR.
function assColor(hex, alpha = 0) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  const h = m ? m[1] : 'ffffff';
  const a = Math.max(0, Math.min(255, Math.round(alpha))).toString(16).padStart(2, '0');
  return `&H${a}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
}

const STYLES = {
  // H! signature: the spoken word lights up in the accent colour and grows a little.
  pulse: { font: 'cairo', size: 1, color: '#ffffff', accent: '#ffd23f', outline: '#000000', mode: 'highlight', scale: 112, maxWords: 4, upper: false },
  // One or two words at a time, big, for fast cuts.
  punch: { font: 'cairo', size: 1.35, color: '#ffffff', accent: '#ffffff', outline: '#000000', mode: 'single', scale: 100, maxWords: 2, upper: true },
  // Words fill with colour as they are spoken and stay filled.
  karaoke: { font: 'kufi', size: 0.92, color: '#ffffff', accent: '#62f2c2', outline: '#0b0b14', mode: 'fill', scale: 100, maxWords: 5, upper: false },
  // A soft dark panel behind the line, the spoken word in the accent colour.
  glass: { font: 'plex', size: 0.9, color: '#ffffff', accent: '#a9a7ff', outline: '#000000', mode: 'highlight', box: true, scale: 100, maxWords: 5, upper: false },
  // Plain lines, no animation. Best for lessons and long explanations.
  clean: { font: 'plex', size: 0.85, color: '#ffffff', accent: '#ffffff', outline: '#000000', mode: 'plain', scale: 100, maxWords: 7, upper: false },
};

const STYLE_IDS = Object.keys(STYLES);

// Splits words into pages: at most maxWords and maxChars, a new page after
// a sentence end or a pause, never shorter than minDur on screen.
function pages(words, { maxWords = 4, maxChars = 22, pause = 0.55 } = {}) {
  const out = [];
  let cur = [];
  const flush = () => {
    if (cur.length) out.push(cur);
    cur = [];
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const chars = cur.reduce((n, x) => n + x.w.length + 1, 0) + w.w.length;
    if (cur.length && (cur.length >= maxWords || chars > maxChars || w.s - cur[cur.length - 1].e >= pause)) flush();
    cur.push(w);
    if (END_PUNCT.test(w.w) || /[,،؛;:]$/.test(w.w)) flush();
  }
  flush();
  return out.map((ws, i) => {
    const next = out[i + 1];
    const start = ws[0].s;
    let end = ws[ws.length - 1].e;
    // Hold the page until the next one starts when the gap is small.
    if (next && next[0].s - end < 0.35) end = next[0].s;
    end = Math.max(end, start + 0.3);
    return { words: ws, start, end };
  });
}

function assTime(sec) {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

function esc(t) {
  return String(t).replace(/\\/g, '\u29F5').replace(/\{/g, '\uFF5B').replace(/\}/g, '\uFF5D').replace(/\n/g, ' ');
}

function caseOf(t, upper) {
  return upper && !isArabic(t) ? t.toUpperCase() : t;
}

// Vertical videos keep captions above the app buttons on TikTok, Reels and Shorts.
// position: 'low' | 'middle' | 'high'
function layout(width, height, { position = 'low', size = 1 } = {}) {
  const vertical = height > width;
  const base = Math.min(width, height) * (vertical ? 0.085 : 0.065);
  const fontSize = Math.round(base * size);
  const marginH = Math.round(width * 0.07);
  const fromBottom = { low: vertical ? 0.26 : 0.08, middle: 0.45, high: vertical ? 0.7 : 0.75 }[position] ?? 0.26;
  return { fontSize, marginH, marginV: Math.round(height * fromBottom), alignment: 2 };
}

// opts: { style, position, size (0.7..1.5), accent, color, font }
function captionsToAss(words, width, height, opts = {}) {
  const st = { ...(STYLES[opts.style] || STYLES.pulse) };
  if (opts.accent) st.accent = opts.accent;
  if (opts.color) st.color = opts.color;
  if (opts.font && FONTS[opts.font]) st.font = opts.font;
  const L = layout(width, height, { position: opts.position, size: (Number(opts.size) || 1) * st.size });
  const fs = L.fontSize;
  // BorderStyle 4 draws one rounded-free box behind the whole line (BackColour),
  // where 3 would draw a box per text run with seams between Arabic and Latin.
  const outline = st.box ? Math.round(fs * 0.22) : Math.max(3, Math.round(fs / 11));
  const shadow = st.box ? 0 : Math.max(2, Math.round(fs / 22));
  const borderStyle = st.box ? 4 : 1;
  const outlineCol = st.box ? assColor('#000000', 0xff) : assColor(st.outline);
  const backCol = st.box ? assColor('#0d0d16', 0x40) : assColor('#000000', 0x7f);
  // Encoding -1 lets libass pick each line's base direction from its first
  // strong letter. Lines with Arabic carry a right-to-left mark (rtlText) so a
  // page that starts with an English word still reads right to left.
  const style = `Style: Cap,${FONTS[st.font]},${fs},${assColor(st.color)},${assColor(st.accent)},${outlineCol},${backCol},0,0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${L.alignment},${L.marginH},${L.marginH},${L.marginV},-1`;
  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    style,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = [];
  const acc = `{\\c${assColor(st.accent)}}`;
  const base = `{\\c${assColor(st.color)}}`;
  const ps = pages(words, { maxWords: opts.maxWords || st.maxWords, maxChars: st.mode === 'single' ? 14 : Math.round(26 / Math.max(0.7, st.size)) });
  for (const p of ps) {
    const ws = p.words;
    if (st.mode === 'plain') {
      lines.push(dlg(p.start, p.end, ws.map((w) => esc(caseOf(w.w, st.upper))).join(' ')));
      continue;
    }
    if (st.mode === 'single') {
      // Pop in: starts slightly smaller and settles.
      lines.push(dlg(p.start, p.end, `{\\fscx86\\fscy86\\t(0,90,\\fscx100\\fscy100)}` + ws.map((w) => esc(caseOf(w.w, st.upper))).join(' ')));
      continue;
    }
    // One event per word slice: the whole page is shown, the spoken word marked.
    for (let i = 0; i < ws.length; i++) {
      const s = i === 0 ? p.start : ws[i].s;
      const e = i + 1 < ws.length ? ws[i + 1].s : p.end;
      if (e - s < 0.01) continue;
      const text = ws
        .map((w, j) => {
          const t = esc(caseOf(w.w, st.upper));
          if (st.mode === 'fill') return (j <= i ? acc : base) + t;
          if (j === i) return `${acc}{\\fscx${st.scale}\\fscy${st.scale}}${t}{\\fscx100\\fscy100}${base}`;
          return t;
        })
        .join(' ');
      lines.push(dlg(s, e, base + text));
    }
  }
  return head.concat(lines).join('\n') + '\n';
}

function dlg(s, e, text) {
  return `Dialogue: 0,${assTime(s)},${assTime(e)},Cap,,0,0,0,,${rtlText(text)}`;
}

const RLM = '\u200F';

// libass decides each line's direction from its first strong letter, so
// "Clip اليوم،" would be drawn left to right with the words swapped and the
// comma on the wrong side. Every line (between \N or \n breaks, outside
// {tags}) that holds Arabic starts with a right-to-left mark; English-only
// lines are left alone.
function rtlText(text) {
  const lines = [''];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (!depth && ch === '\\' && (text[i + 1] === 'N' || text[i + 1] === 'n')) {
      lines[lines.length - 1] += ch + text[i + 1];
      lines.push('');
      i++;
      continue;
    }
    lines[lines.length - 1] += ch;
  }
  return lines.map((l) => (isArabic(l.replace(/\{[^}]*\}/g, '')) ? RLM + l : l)).join('');
}

// A title for the cover image, near the top.
function titleToAss(title, width, height) {
  const fs = Math.round(Math.min(width, height) * 0.11);
  const mh = Math.round(width * 0.08);
  const mv = Math.round(height * 0.1);
  const style = `Style: Title,${FONTS.cairo},${fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,0,0,0,0,100,100,0,0,1,${Math.max(3, Math.round(fs / 10))},${Math.max(2, Math.round(fs / 20))},8,${mh},${mh},${mv},-1`;
  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${width}`, `PlayResY: ${height}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    style, '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,9:59:59.00,Title,,0,0,0,,${rtlText(esc(title))}`,
  ].join('\n') + '\n';
}

// SRT with one cue per page, for uploading as separate subtitles.
function wordsToSrt(words, opts = {}) {
  const t = (sec) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))},${p(ms % 1000, 3)}`;
  };
  return pages(words, { maxWords: opts.maxWords || 7, maxChars: 42 })
    .map((p, i) => `${i + 1}\n${t(p.start)} --> ${t(p.end)}\n${p.words.map((w) => w.w).join(' ')}\n`)
    .join('\n');
}

module.exports = { STYLES, STYLE_IDS, FONTS, pages, captionsToAss, titleToAss, wordsToSrt, assColor, assTime, layout, rtlText };
