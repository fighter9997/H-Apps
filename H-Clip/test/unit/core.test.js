'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { parseWhisperJson, sentences, wordsBetween, isHallucination } = require('../../src/core/transcript');
const cap = require('../../src/core/captions');
const { findHighlights, snapToSentences, titleOf } = require('../../src/core/highlights');
const { planClip, planClips, SHAPES, safeName } = require('../../src/core/clips');
const { createStore, projectId } = require('../../src/core/store');
const { whisperLang, speechPlan } = require('../../src/core/pipeline');
const { MODELS } = require('../../src/core/models');
const { buildArgs } = require('../../src/core/whisper');
const { candidatePool, pickRated } = require('../../src/core/highlights');
const models = require('../../src/core/models');

function words(text, start = 0, step = 0.45) {
  return text.split(' ').map((w, i) => ({ w, s: start + i * step, e: start + i * step + step * 0.85 }));
}

test('whisper JSON: special tokens and broken bytes are dropped, multi-word segments split', () => {
  const js = {
    result: { language: 'ar' },
    transcription: [
      { offsets: { from: 0, to: 300 }, text: '[_BEG_]' },
      { offsets: { from: 300, to: 900 }, text: ' شلونك' },
      { offsets: { from: 900, to: 1500 }, text: ' گلبي\uFFFD' },
      { offsets: { from: 1500, to: 2500 }, text: ' how are you' },
    ],
  };
  const r = parseWhisperJson(JSON.stringify(js));
  assert.equal(r.language, 'ar');
  assert.deepEqual(r.words.map((w) => w.w), ['شلونك', 'گلبي', 'how', 'are', 'you']);
  assert.ok(r.words[2].s >= 1.5 && r.words[4].e <= 2.5 + 1e-9);
  for (let i = 1; i < r.words.length; i++) assert.ok(r.words[i].s >= r.words[i - 1].s);
});

test('invented subtitle credits are removed, real speech kept', () => {
  assert.ok(isHallucination('ترجمة نانسي قنقر'));
  assert.ok(isHallucination('Thanks for watching!'));
  assert.ok(!isHallucination('Thanks for coming to the meetup, here is the plan.'));
  const js = { transcription: [...'اليوم نحچي عن الفلوس.'.split(' '), ...'ترجمة نانسي قنقر'.split(' ')].map((w, i) => ({ offsets: { from: i * 400, to: i * 400 + 350 }, text: ` ${w}` })) };
  assert.deepEqual(parseWhisperJson(js).words.map((w) => w.w), ['اليوم', 'نحچي', 'عن', 'الفلوس.']);
});

test('sentences end on . ? ؟ and long pauses', () => {
  const ws = [...words('Why save? ليش ما نحوش؟'), { w: 'after', s: 10, e: 10.3 }];
  const ss = sentences(ws);
  assert.deepEqual(ss.map((s) => s.text), ['Why save?', 'ليش ما نحوش؟', 'after']);
});

test('wordsBetween makes times relative and clips to the range', () => {
  const ws = words('a b c d e', 0, 1);
  const r = wordsBetween(ws, 1, 3);
  assert.deepEqual(r.map((w) => w.w), ['b', 'c']);
  assert.equal(r[0].s, 0);
});

test('captions: Arabic, Iraqi letters and English go into a valid ASS file', () => {
  const ws = words('شلونك گلبي چا وين رايح؟ This is the one habit');
  for (const style of cap.STYLE_IDS) {
    const ass = cap.captionsToAss(ws, 1080, 1920, { style });
    assert.match(ass, /PlayResX: 1080/);
    assert.match(ass, /,-1\n/); // base direction from the text (RTL for Arabic)
    assert.ok(ass.includes('گلبي'));
    assert.ok(!/NaN/.test(ass), style);
    const dl = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
    assert.ok(dl.length > 0);
  }
  // the glass style draws one box per line
  assert.match(cap.captionsToAss(ws, 1080, 1920, { style: 'glass' }), /,4,\d+,0,/);
});

test('caption pages break at punctuation and pauses', () => {
  const ws = [...words('one two three four five six'), { w: 'later', s: 9, e: 9.3 }];
  const ps = cap.pages(ws, { maxWords: 4 });
  assert.deepEqual(ps.map((p) => p.words.length), [4, 2, 1]);
  assert.ok(ps[0].end <= ps[1].start + 1e-9);
});

test('caption text cannot break the ASS file', () => {
  const ass = cap.captionsToAss([{ w: '{\\pos(0,0)}hi', s: 0, e: 1 }], 1080, 1920, { style: 'clean' });
  assert.ok(!ass.includes('{\\pos'));
});

test('ASS colors are &HAABBGGRR', () => {
  assert.equal(cap.assColor('#ffd23f'), '&H003FD2FF');
  assert.equal(cap.assColor('#000000', 0x7f), '&H7F000000');
});

test('SRT from words', () => {
  const srt = cap.wordsToSrt(words('ليش الناس ما تحوش؟ Pay yourself first.'));
  assert.match(srt, /^1\n00:00:00,000 --> /);
  assert.ok(srt.includes('ليش الناس ما تحوش؟'));
});

test('highlights: picks hooks, never overlaps, respects length', () => {
  const script =
    'Hello everyone and welcome back. Today is a normal day. ' +
    'Why do most people never save any money? The truth is simple, they spend first! Pay yourself first every month and it changes everything. ' +
    'We went to the store. It was fine. Nothing happened there. The weather was okay. ' +
    'ليش أغلب الناس ما يحوشون؟ الحقيقة بسيطة، يصرفون أول شي! والله هاي أكبر غلطة. ' +
    'And then we talked about other things. That was the end.';
  const ws = words(script);
  const hs = findHighlights(ws, { min: 6, target: 10, max: 16, count: 3 });
  assert.ok(hs.length >= 2);
  for (const h of hs) assert.ok(h.duration >= 6 - 0.5 && h.duration <= 16 + 0.5, String(h.duration));
  for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) assert.ok(hs[i].end <= hs[j].start || hs[j].end <= hs[i].start);
  assert.ok(/Why do most|ليش/.test(hs[0].title), hs[0].title);
  assert.ok(hs[0].score >= hs[hs.length - 1].score);
  assert.ok(hs[0].reasons.includes('question'));
});

test('highlights: a video shorter than one clip gives one clip, empty gives none', () => {
  assert.equal(findHighlights(words('short talk here.'), { min: 20, target: 30, max: 40 }).length, 1);
  assert.deepEqual(findHighlights([]), []);
});

test('snap moves edges to sentence edges', () => {
  const ws = words('One two. Three four. Five six.', 0, 1);
  const r = snapToSentences(ws, 1.6, 4.1);
  assert.equal(r.start, 2);
  assert.ok(Math.abs(r.end - 3.85) < 1e-9);
});

test('titles are cut at a word', () => {
  assert.equal(titleOf('short'), 'short');
  const t = titleOf('word '.repeat(40));
  assert.ok(t.endsWith('…') && t.length <= 61);
});

test('clip plan: cut, reframe, captions, cover and SRT', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-unit-'));
  const info = { duration: 120, fps: 30, hasAudio: true };
  const ws = words('ليش الناس ما تحوش؟ Pay yourself first.', 10);
  const jobs = planClip({ id: 'c1', start: 10, end: 20, title: 'ليش؟ / test', framing: 'crop', focusX: 0.3 }, { input: '/v/in.mp4', info, words: ws, shape: '9:16', captions: { style: 'pulse' }, cover: true, srt: true, outDir: out });
  assert.deepEqual(jobs.map((j) => j.kind), ['video', 'srt', 'cover']);
  const v = jobs[0];
  assert.equal(v.args[v.args.indexOf('-ss') + 1], '10.000');
  assert.equal(v.args[v.args.indexOf('-t') + 1], '10.000');
  assert.match(v.args[v.args.indexOf('-filter_complex') + 1], /crop=1080:1920.*ass=captions\.ass:fontsdir=fonts\[v\]$/);
  assert.ok(v.files['captions.ass'].includes('ليش'));
  assert.ok(!path.basename(v.output).includes('/'));
  assert.equal(safeName('a:b?c'), 'a b c');
  // no captions, no SRT when off or no words
  const j2 = planClip({ id: 'c2', start: 0, end: 5 }, { input: '/v/in.mp4', info, words: [], shape: '1:1', captions: null, outDir: out });
  assert.deepEqual(j2.map((j) => j.kind), ['video']);
  assert.doesNotMatch(j2[0].args.join(' '), /ass=/);
  assert.throws(() => planClip({ start: 5, end: 5.5 }, { input: '/v', info, outDir: out }), /one second/);
  // names never collide within one export
  const many = planClips([{ id: 'a', start: 0, end: 5, title: 'x' }, { id: 'b', start: 5, end: 10, title: 'x' }], { input: '/v/in.mp4', info, shape: '9:16', outDir: out });
  assert.notEqual(many[0].output, many[1].output);
  assert.deepEqual(Object.keys(SHAPES), ['9:16', '1:1', '4:5', '16:9']);
  fs.rmSync(out, { recursive: true, force: true });
});

test('store keeps projects and settings, and refuses odd ids', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-store-'));
  const st = createStore(dir);
  const id = projectId(path.join(dir, 'v.mp4'), 10, 1000);
  assert.match(id, /^[0-9a-f]{16}$/);
  st.saveProject({ id, path: path.join(dir, 'v.mp4'), name: 'v.mp4', duration: 60, clips: [{ id: 'c1' }], words: [] });
  assert.equal(st.loadProject(id).name, 'v.mp4');
  assert.equal(st.listProjects()[0].missing, true);
  assert.throws(() => st.loadProject('../../etc/passwd'), /Bad project id/);
  st.setSettings({ uiLang: 'ar' });
  assert.equal(st.setSettings({ theme: 'dark' }).uiLang, 'ar');
  st.removeProject(id);
  assert.equal(st.listProjects().length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('language choices map to whisper and pick the speech models', () => {
  assert.equal(whisperLang('iq'), 'ar');
  assert.equal(whisperLang('xx'), 'auto');
  assert.deepEqual(speechPlan('en'), { findModel: 'whisper-base', captionModel: 'whisper-turbo', greedyFind: true });
  for (const l of ['ar', 'iq']) assert.deepEqual(speechPlan(l), { findModel: 'whisper-ar', captionModel: 'whisper-ar', greedyFind: false });
  assert.deepEqual(speechPlan('auto'), { findModel: 'whisper-turbo', captionModel: 'whisper-turbo', greedyFind: false });
  for (const id of ['whisper-base', 'whisper-turbo']) assert.ok(MODELS[id], id);
  const beam = buildArgs({ model: 'm', wav: 'w', outBase: 'o', language: 'ar' });
  assert.ok(beam.includes('-sow') && beam.includes('-ojf'));
  assert.ok(!beam.includes('-bs') && !beam.includes('--prompt'));
  const greedy = buildArgs({ model: 'm', wav: 'w', outBase: 'o', language: 'en', greedy: true });
  assert.equal(greedy[greedy.indexOf('-bs') + 1], '1');
});

test('smart ranking keeps the best-rated candidates that do not overlap', () => {
  const r = pickRated([
    { start: 0, end: 30, heur: 9, title: 'A' },
    { start: 10, end: 40, heur: 1, title: 'B', llmScore: 9, llmTitle: 'Best' },
    { start: 35, end: 60, heur: 5, title: 'C', llmScore: 7 },
    { start: 60, end: 90, heur: 8, title: 'D', llmScore: 7 },
  ], 3);
  // B wins; C and A overlap B; D is next best on its own.
  assert.deepEqual(r.map((c) => c.title), ['Best', 'D']);
  assert.equal(r[0].score, 90);
});

test('smart ranking pool: one candidate per 30 seconds, up to the limit', () => {
  const words = [];
  for (let k = 0; k < 600; k++) words.push({ w: k % 12 === 11 ? 'done.' : 'word', s: k * 0.5, e: k * 0.5 + 0.4 });
  const pool = candidatePool(words, { min: 15, target: 25, max: 40, limit: 40 });
  const slots = pool.map((c) => Math.floor(c.start / 30));
  assert.equal(new Set(slots).size, slots.length);
  assert.ok(pool.length > 3 && pool.length <= 40);
  assert.ok(pool.every((c) => c.text && c.end > c.start));
});

test('models: every download is https from Hugging Face or this project\'s own release', () => {
  for (const m of Object.values(models.MODELS)) assert.match(m.url, /^https:\/\/(huggingface\.co\/|github\.com\/fighter9997\/H-Apps\/releases\/download\/clip-models-v\d+\/)/);
});

test('models: every model has a pinned size and SHA-256', () => {
  for (const [id, m] of Object.entries(models.MODELS)) {
    assert.match(String(m.sha256), /^[0-9a-f]{64}$/, id);
    assert.ok(Number.isInteger(m.size) && m.size > 1e6, id);
  }
});

test('long audio: cut into pieces of at most 28 s at the quietest moment', () => {
  const { planPieces } = require('../../src/core/whisper');
  const rate = 16000;
  // 70 s of tone with silence from 20.0 to 20.6 s and from 45.0 to 45.6 s.
  const pcm = Buffer.alloc(rate * 70 * 2);
  for (let k = 0; k < rate * 70; k++) {
    const t = k / rate;
    const quiet = (t >= 20 && t < 20.6) || (t >= 45 && t < 45.6);
    pcm.writeInt16LE(quiet ? 0 : Math.round(8000 * Math.sin(k / 7)), k * 2);
  }
  const pieces = planPieces(pcm, rate);
  assert.ok(pieces.every((p) => p.end - p.start <= 29.51), JSON.stringify(pieces));
  assert.ok(Math.abs(pieces[0].end - 20.3) < 0.35, `first cut ${pieces[0].end}`);
  assert.ok(Math.abs(pieces[1].end - 45.3) < 0.35, `second cut ${pieces[1].end}`);
  assert.equal(pieces[pieces.length - 1].end, 70);
});

test('long audio: one engine run per batch, each piece placed at its own time', async () => {
  const { transcribeLong, writeWav } = require('../../src/core/whisper');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-long-'));
  const wav = path.join(dir, 'a.wav');
  writeWav(wav, Buffer.alloc(16000 * 2 * 95), 16000);
  const before = process.env.H_CLIP_WHISPER;
  process.env.H_CLIP_WHISPER = path.join(__dirname, '..', 'fixtures', 'fake-whisper.js');
  try {
    const seen = [];
    const r = await transcribeLong(wav, { model: 'm', language: 'en', onProgress: (p) => seen.push(p) });
    assert.ok(r.words.length > 150);
    for (let k = 1; k < r.words.length; k++) assert.ok(r.words[k].s >= r.words[k - 1].s - 1e-6);
    assert.ok(r.words[r.words.length - 1].e <= 95.01 && r.words[r.words.length - 1].s > 80);
    assert.ok(seen.every((p, k) => k === 0 || p >= seen[k - 1] - 1e-9) && seen[seen.length - 1] > 0.99);
  } finally {
    if (before === undefined) delete process.env.H_CLIP_WHISPER;
    else process.env.H_CLIP_WHISPER = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('long audio: progress moves after every piece, even when the engine prints none', async () => {
  // The engine prints no progress line for a piece under 30 s, so a whole batch of pieces
  // used to sit at one number until the last piece was done (seen on a slow Intel Mac).
  const { transcribeLong, writeWav } = require('../../src/core/whisper');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-quiet-'));
  const wav = path.join(dir, 'a.wav');
  writeWav(wav, Buffer.alloc(16000 * 2 * 130), 16000);
  const before = process.env.H_CLIP_WHISPER;
  process.env.H_CLIP_WHISPER = path.join(__dirname, '..', 'fixtures', 'fake-whisper.js');
  process.env.H_FAKE_WHISPER_SILENT = '900';
  try {
    const seen = [];
    await transcribeLong(wav, { model: 'm', language: 'en', onProgress: (p) => seen.push(p) });
    const steps = new Set(seen.map((p) => p.toFixed(3)));
    assert.ok(steps.size >= 4, `progress values: ${[...steps].join(' ')}`);
    assert.ok(seen.every((p, k) => k === 0 || p >= seen[k - 1] - 1e-9) && seen[seen.length - 1] > 0.99);
  } finally {
    delete process.env.H_FAKE_WHISPER_SILENT;
    if (before === undefined) delete process.env.H_CLIP_WHISPER;
    else process.env.H_CLIP_WHISPER = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Windows: engines get plain-letter paths when the user name is Arabic', () => {
  // whisper-cli read C:\Users\حسين... as question marks and printed its usage (seen on a
  // Windows runner with an Arabic profile: "Speech engine failed (code 2)").
  const { engineFiles } = require('../../src/core/winpath');
  const model = 'C:\\Users\\حسين تجربة\\AppData\\Roaming\\H Clip\\models\\ggml-turbo.bin';
  const wav = 'C:\\Users\\حسين تجربة\\AppData\\Local\\Temp\\h-clip-pieces-1\\p00000.wav';
  const f = engineFiles([model, wav], { platform: 'win32', short: () => null });
  assert.equal(f.cwd, 'C:\\Users\\حسين تجربة\\AppData');
  assert.equal(f.arg(model), 'Roaming\\H Clip\\models\\ggml-turbo.bin');
  assert.equal(f.arg(wav), 'Local\\Temp\\h-clip-pieces-1\\p00000.wav');
  // Plain paths, and other systems, are left alone.
  assert.equal(engineFiles(['C:\\Users\\sam\\m.bin'], { platform: 'win32' }).cwd, undefined);
  assert.equal(engineFiles(['/home/حسين/m.bin'], { platform: 'linux' }).arg('/home/حسين/m.bin'), '/home/حسين/m.bin');
  // Another drive: the short 8.3 name, or a clear message when the disk has none.
  const other = 'D:\\نماذج\\m.bin';
  assert.equal(engineFiles([model, other], { platform: 'win32', short: () => 'D:\\9C1F~1\\m.bin' }).arg(other), 'D:\\9C1F~1\\m.bin');
  assert.throws(() => engineFiles([model, other], { platform: 'win32', short: () => null }).arg(other), /can't be read/);
  // With 8.3 names turned off (common on new Windows) cmd prints the long name, and
  // letters outside the console's code page come out as question marks. That is not
  // a usable path: say clearly what is wrong instead of running the engine on it.
  assert.throws(() => engineFiles([model, other], { platform: 'win32', short: () => 'D:\\????\\m.bin' }).arg(other), /can't be read/);
});

test('Windows: the short-name lookup reaches cmd with its quotes intact', () => {
  // Node quotes each argument for programs that read \" as a quote; cmd.exe does not,
  // so `for %A in ("D:\...")` arrived as `(\"D:\...\")` and never found the file.
  // The command goes to cmd as written (verbatim, with /s) instead.
  const { shortName } = require('../../src/core/winpath');
  const file = 'D:\\نماذج قديمة (2)\\m.bin';
  const calls = [];
  const exec = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return 'D:\\9C1F~1\\m.bin\r\n';
  };
  assert.equal(shortName(file, { exec, exists: (p) => p === 'D:\\9C1F~1\\m.bin' }), 'D:\\9C1F~1\\m.bin');
  const { cmd, args, opts } = calls[0];
  assert.equal(cmd, 'cmd.exe');
  assert.equal(opts.windowsVerbatimArguments, true);
  // What cmd runs: the command line after /c, with /s taking off the first and last quote.
  const line = args.join(' ');
  assert.match(line, /^\/d \/s \/c "/);
  const run = line.replace(/^\/d \/s \/c /, '').replace(/^"/, '').replace(/"$/, '');
  assert.equal(run, `for %A in ("${file}") do @echo %~sA`);
  // An answer that is not an existing file, or holds "?", is not used.
  assert.equal(shortName(file, { exec, exists: () => false }), null);
  assert.equal(shortName(file, { exec: () => 'D:\\????\\m.bin', exists: () => true }), null);
  assert.equal(shortName(file, { exec: () => { throw new Error('no cmd'); }, exists: () => true }), null);
});

test('words keep how sure the model was (lowest text token), and edits keep it', () => {
  const { parseWhisperJson, cleanWords } = require('../../src/core/transcript');
  const r = parseWhisperJson({
    transcription: [
      { offsets: { from: 0, to: 400 }, text: ' شلونك', tokens: [{ text: '[_BEG_]', p: 0.2 }, { text: ' شل', p: 0.9 }, { text: 'ونك', p: 0.4 }] },
      { offsets: { from: 400, to: 800 }, text: ' زين', tokens: [{ text: ' زين', p: 0.97 }] },
      { offsets: { from: 800, to: 1200 }, text: ' بلا' },
    ],
  });
  assert.deepEqual(r.words.map((w) => w.p), [0.4, 0.97, undefined]);
  const kept = cleanWords([{ w: 'x', s: 0, e: 1, p: 0.3, ok: true }]);
  assert.equal(kept[0].p, 0.3);
  assert.equal(kept[0].ok, true);
});
