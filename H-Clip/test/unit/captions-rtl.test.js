'use strict';
// Arabic caption direction and safe clip file names.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const cap = require('../../src/core/captions');
const { planClip, safeName } = require('../../src/core/clips');

const RLM = '\u200F';
const ARABIC = /[\u0600-\u06FF]/;

function words(text, start = 0, step = 0.45) {
  return text.split(' ').map((w, i) => ({ w, s: start + i * step, e: start + i * step + step * 0.85 }));
}
const dialogues = (ass) => ass.split('\n').filter((l) => l.startsWith('Dialogue:')).map((l) => l.split(',').slice(9).join(','));

test('captions: an Arabic line that starts with an English word is still right to left', () => {
  for (const style of cap.STYLE_IDS) {
    const texts = dialogues(cap.captionsToAss(words('Clip اليوم،'), 1080, 1920, { style }));
    assert.ok(texts.length > 0, style);
    for (const t of texts) {
      assert.ok(t.startsWith(RLM), `${style}: ${JSON.stringify(t)}`);
      assert.equal(t.split(RLM).length - 1, 1, `${style}: exactly one mark`);
    }
  }
});

test('captions: English-only lines get no direction mark', () => {
  for (const style of cap.STYLE_IDS) {
    for (const t of dialogues(cap.captionsToAss(words('This is the one habit.'), 1080, 1920, { style }))) {
      assert.ok(!t.includes(RLM), style);
    }
  }
});

test('captions: word highlight and fill tags stay on the right word with the mark', () => {
  const acc = `{\\c${cap.assColor('#ffd23f')}}`;
  const pulse = dialogues(cap.captionsToAss(words('Clip اليوم حلو'), 1080, 1920, { style: 'pulse' }));
  assert.equal(pulse.length, 3);
  const spoken = ['Clip', 'اليوم', 'حلو'];
  pulse.forEach((t, i) => {
    assert.ok(t.startsWith(RLM));
    assert.ok(t.includes(`${acc}{\\fscx112\\fscy112}${spoken[i]}{\\fscx100\\fscy100}`), t);
  });
  const fillAcc = `{\\c${cap.assColor('#62f2c2')}}`;
  const fillBase = `{\\c${cap.assColor('#ffffff')}}`;
  const fill = dialogues(cap.captionsToAss(words('TikTok يحظر حسابي'), 1080, 1920, { style: 'karaoke' }));
  assert.equal(fill[1], `${RLM}${fillBase}${fillAcc}TikTok ${fillAcc}يحظر ${fillBase}حسابي`);
});

test('captions: every Arabic line after a hard break gets its own mark', () => {
  assert.equal(cap.rtlText('مرحبا\\NClip اليوم،'), `${RLM}مرحبا\\N${RLM}Clip اليوم،`);
  // an English-only line inside an Arabic event keeps its own direction
  assert.equal(cap.rtlText('مرحبا\\NSee you.'), `${RLM}مرحبا\\NSee you.`);
  // tags are not text: the mark goes in front, nothing inside a tag changes
  assert.equal(cap.rtlText('{\\c&H00FFFFFF}Clip اليوم'), `${RLM}{\\c&H00FFFFFF}Clip اليوم`);
  assert.equal(cap.rtlText('{\\fnX\\N}Clip'), '{\\fnX\\N}Clip');
  assert.equal(cap.rtlText('Plain English'), 'Plain English');
});

test('cover title: Arabic title gets the mark, English title does not', () => {
  const ar = dialogues(cap.titleToAss('Clip اليوم، 25 دولار!', 1080, 1920));
  assert.equal(ar[0], `${RLM}Clip اليوم، 25 دولار!`);
  assert.ok(!dialogues(cap.titleToAss('Pay yourself first!', 1080, 1920))[0].includes(RLM));
});

// ---- file names ----

const graphemes = (s) => [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(s)].map((g) => g.segment);
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;

function assertSafe(name, input) {
  assert.ok(name.length > 0, input);
  assert.ok(!/[<>:"/\\|?*\u0000-\u001F\u007F]/.test(name), `forbidden char in ${JSON.stringify(name)}`);
  assert.ok(!/\p{Cs}/u.test(name), `half an emoji in ${JSON.stringify(name)}`);
  assert.ok(!name.includes('\uFFFD'), `replacement char in ${JSON.stringify(name)}`);
  assert.ok(!/[. ]$/.test(name), `trailing dot or space in ${JSON.stringify(name)}`);
  assert.ok(!/^ /.test(name), `leading space in ${JSON.stringify(name)}`);
  assert.ok(!RESERVED.test(name.split('.')[0].trimEnd()), `reserved name ${JSON.stringify(name)}`);
  assert.ok(graphemes(name).length <= 70, `too long ${JSON.stringify(name)}`);
  assert.ok(Buffer.byteLength(name) <= 200, `too many bytes ${JSON.stringify(name)}`);
}

test('file names: emoji are never cut in half', () => {
  const odd = 'a' + '😀'.repeat(80);
  assertSafe(safeName(odd), odd);
  const family = 'x'.repeat(65) + '👨‍👩‍👧‍👦 done';
  const out = safeName(family);
  assertSafe(out, family);
  // every character cluster in the name is a whole one from the title
  for (const g of graphemes(out)) assert.ok(graphemes(family).includes(g), JSON.stringify(g));
  const flags = '🇮🇶'.repeat(60);
  assertSafe(safeName(flags), flags);
  for (const g of graphemes(safeName(flags))) assert.equal(g, '🇮🇶');
});

test('file names: no trailing dot or space after the cut, no reserved Windows names', () => {
  const inputs = [
    'a'.repeat(69) + '. b',
    'a'.repeat(69) + ' b',
    'CON', 'con', 'nul.txt', 'COM1', 'Lpt9 ', 'AUX.', 'prn . x', 'CONIN$', 'com¹',
    'a<b>c:d"e/f\\g|h?i*j\u0001k\u007Fl',
    '\uD83D lone half', 'end \uDE00',
    '...', '   ', '', '<>:"/\\|?*',
    '👨‍👩‍👧‍👦'.repeat(70),
    'ليش الناس ما تحوش فلوسها؟ '.repeat(5),
  ];
  for (const s of inputs) assertSafe(safeName(s), s);
  assert.equal(safeName('a:b?c'), 'a b c');
  assert.equal(safeName(''), 'clip');
  assert.equal(safeName('...'), 'clip');
  assert.equal(safeName('شلونك 😀'), 'شلونك 😀');
});

test('clip plan: an emoji title near the cut gives a clean .mp4 name', () => {
  const info = { duration: 120, fps: 30, hasAudio: true };
  const title = 'Clip اليوم! ' + '🔥'.repeat(60);
  const jobs = planClip({ id: 'c', start: 1, end: 5, title }, { input: '/v/talk.mp4', info, words: [], shape: '9:16', captions: null, cover: true, outDir: '/out' });
  for (const j of jobs) {
    const base = path.basename(j.output);
    assert.ok(!/\p{Cs}/u.test(base) && !base.includes('\uFFFD'), base);
  }
  assert.match(path.basename(jobs[0].output), /🔥\.mp4$/);
});
