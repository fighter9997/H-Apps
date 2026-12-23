'use strict';
// Real engine, real speech: runs where CI has built whisper-cli and fetched a
// small model (H_CLIP_TEST_MODEL) and a speech sample (H_CLIP_TEST_SPEECH,
// the JFK clip from whisper.cpp). Skipped elsewhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { whisperPath } = require('../../src/core/engines');
const { transcribeWav } = require('../../src/core/whisper');
const { analyze } = require('../../src/core/pipeline');
const { planClips } = require('../../src/core/clips');
const { runAll } = require('../../src/core/runner');
const { probe, ffmpegPath } = require('../../src/core/ffmpeg');

const MODEL = process.env.H_CLIP_TEST_MODEL;
const SPEECH = process.env.H_CLIP_TEST_SPEECH;
const ready = Boolean(whisperPath() && MODEL && SPEECH && fs.existsSync(MODEL) && fs.existsSync(SPEECH));

test('whisper-cli from this build transcribes real speech with word times', { skip: !ready && 'engine or model not here' }, async () => {
  const r = await transcribeWav(SPEECH, { model: MODEL, language: 'en' });
  const text = r.words.map((w) => w.w).join(' ').toLowerCase();
  assert.match(text, /ask not what your country can do for you/);
  assert.ok(r.words.length > 15);
  for (let i = 1; i < r.words.length; i++) assert.ok(r.words[i].s >= r.words[i - 1].s);
});

test('whole pipeline on a 70 second video: clips found and exported with captions', { skip: !ready && 'engine or model not here' }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-int-'));
  // speech, a pause, speech again, over a moving picture
  const video = path.join(work, 'talk.mp4');
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25:d=70',
    '-i', SPEECH, '-i', SPEECH, '-i', SPEECH,
    '-filter_complex', '[1:a]adelay=2000|2000[a1];[2:a]adelay=26000|26000[a2];[3:a]adelay=50000|50000[a3];[a1][a2][a3]amix=inputs=3:normalize=0,apad[a]',
    '-map', '0:v', '-map', '[a]', '-t', '70', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', video]);
  assert.equal(r.status, 0, r.stderr.toString());
  // the pipeline reads models by id from <base>/models: put the test model there
  const base = path.join(work, 'base');
  fs.mkdirSync(path.join(base, 'models'), { recursive: true });
  fs.copyFileSync(MODEL, path.join(base, 'models', 'ggml-large-v3-turbo-q5_0.bin'));
  const info = await probe(video);
  const stages = new Set();
  const res = await analyze({ input: video, info, language: 'en', count: 3, length: 'short' }, { base, onUpdate: (u) => stages.add(u.stage) });
  assert.ok(stages.has('listen') && stages.has('find') && stages.has('done'));
  assert.ok(res.clips.length >= 1, 'found clips');
  assert.match(res.words.map((w) => w.w).join(' ').toLowerCase(), /country/);
  const out = path.join(work, 'out');
  fs.mkdirSync(out);
  const jobs = planClips(res.clips.slice(0, 1), { input: video, info, words: res.words, shape: '9:16', captions: { style: 'pulse' }, cover: true, srt: true, outDir: out, preset: 'ultrafast' });
  const done = await runAll(jobs);
  assert.ok(done.every((d) => d.ok), JSON.stringify(done));
  const mp4 = done.find((d) => d.output.endsWith('.mp4')).output;
  const vi = await probe(mp4);
  assert.equal(vi.width, 1080);
  assert.equal(vi.height, 1920);
  assert.ok(fs.readFileSync(done.find((d) => d.output.endsWith('.srt')).output, 'utf8').toLowerCase().includes('country'));
  fs.rmSync(work, { recursive: true, force: true });
});

// ---- clip edges on real recorded speech (FLEURS, Arabic and English) ----
// CI downloads a few FLEURS readings per language (H_CLIP_TEST_FLEURS_AR,
// H_CLIP_TEST_FLEURS_EN: folders of WAVs). Every clip H! Clip makes must start
// and end in a dip of the sound between words, never inside a word.
const { measureLevel, fitClip, FRAME } = require('../../src/core/edges');
const { sentences } = require('../../src/core/transcript');
const { readWav } = require('../../src/core/whisper');

// The cut at t sits between words: the 60 ms around it are within 3 dB of the
// quietest 60 ms within 0.15 s of it, or 10 dB below the loudest sound within
// 0.3 s.
function atDip(lv, t) {
  const f = Math.floor(t / FRAME);
  const at = (k) => (lv[k - 1] + lv[k] + lv[k + 1]) / 3;
  if (f < 1 || f + 1 >= lv.length) return true;
  let low = Infinity;
  let high = 0;
  for (let k = Math.max(1, f - 7); k <= Math.min(lv.length - 2, f + 7); k++) low = Math.min(low, at(k));
  for (let k = Math.max(0, f - 15); k <= Math.min(lv.length - 1, f + 15); k++) high = Math.max(high, lv[k]);
  return at(f) <= low + 3 || at(f) <= high - 10;
}

function speechVideo(dir, wavs, out) {
  // readings one after another, 0.6 s apart, under a moving picture
  const list = path.join(dir, 'list.txt');
  const parts = [];
  wavs.forEach((w, i) => {
    const p = path.join(dir, `r${i}.wav`);
    const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', w, '-af', 'apad=pad_dur=0.6', '-ar', '16000', '-ac', '1', p]);
    assert.equal(r.status, 0, r.stderr.toString());
    parts.push(`file '${p.replace(/'/g, "'\\''")}'`);
  });
  fs.writeFileSync(list, parts.join('\n'));
  const audio = path.join(dir, 'speech.wav');
  let r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', audio]);
  assert.equal(r.status, 0, r.stderr.toString());
  r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25', '-i', audio, '-shortest', '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', out]);
  assert.equal(r.status, 0, r.stderr.toString());
}

function levelOfFile(file, dir) {
  const wav = path.join(dir, `${path.basename(file)}.wav`);
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
  assert.equal(r.status, 0, r.stderr.toString());
  const { rate, pcm } = readWav(wav);
  return Buffer.from(measureLevel(pcm, rate), 'base64');
}

for (const [lang, env] of [['en', 'H_CLIP_TEST_FLEURS_EN'], ['ar', 'H_CLIP_TEST_FLEURS_AR']]) {
  const folder = process.env[env];
  const have = ready && folder && fs.existsSync(folder);
  test(`clip edges sit between words on real ${lang === 'ar' ? 'Arabic' : 'English'} speech`, { skip: !have && 'engine, model or speech not here' }, async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), `h-clip-edges-${lang}-`));
    const wavs = fs.readdirSync(folder).filter((n) => n.endsWith('.wav')).sort().slice(0, 12).map((n) => path.join(folder, n));
    assert.ok(wavs.length >= 4, `only ${wavs.length} readings`);
    const video = path.join(work, 'talk.mp4');
    speechVideo(work, wavs, video);
    const base = path.join(work, 'base');
    fs.mkdirSync(path.join(base, 'models'), { recursive: true });
    fs.copyFileSync(MODEL, path.join(base, 'models', 'ggml-large-v3-turbo-q5_0.bin'));
    const info = await probe(video);
    const res = await analyze({ input: video, info, language: lang, count: 4, length: 'short', findModel: 'whisper-turbo', captionModel: 'whisper-turbo' }, { base });
    assert.ok(res.level && res.words.length > 20, 'words and loudness');
    const lv = Buffer.from(res.level, 'base64');

    // How often the old cut (at the word's own time) lands inside sound, and
    // how often the new one does, over every sentence of the recording.
    const sents = sentences(res.words);
    let oldBad = 0;
    let newBad = 0;
    const bad = [];
    for (const s of sents) {
      const w0 = res.words[s.from];
      const w1 = res.words[s.to];
      if (!atDip(lv, w0.s)) oldBad++;
      if (!atDip(lv, w1.e)) oldBad++;
      const c = fitClip({ start: w0.s, end: w1.e }, res.words, res.level, info.duration);
      for (const t of [c.start, c.end]) {
        if (!atDip(lv, t)) {
          newBad++;
          bad.push(`${t.toFixed(2)} (${s.text.slice(0, 40)})`);
          const near = res.words.filter((w) => w.e > t - 1.5 && w.s < t + 1.5).map((w) => `${w.w}[${w.s}-${w.e}]`).join(' ');
          const f = Math.round(t / FRAME);
          const dB = Array.from(lv.subarray(Math.max(0, f - 50), f + 50)).join(',');
          console.log(`[edges ${lang}] inside sound at ${t}: ${near}\n  dB from ${((f - 50) * FRAME).toFixed(2)} s: ${dB}`);
        }
      }
    }
    console.log(`[edges ${lang}] ${sents.length} sentences, ${2 * sents.length} edges: cut at the word's own time inside sound ${oldBad}, cut by H! Clip inside sound ${newBad}`);
    assert.equal(newBad, 0, `edges inside sound: ${bad.join(', ')}`);

    // The clips themselves, exported: no word cut at either end.
    assert.ok(res.clips.length >= 1, 'found clips');
    // The engine's word times can be 0.15 s off, so a cut may sit up to that
    // far into a word as timed (where the sound shows the real pause), never
    // past its middle; the exported files below are checked on the sound.
    for (const c of res.clips) {
      for (const w of res.words) {
        const m = (w.s + w.e) / 2;
        assert.ok(!(w.s + 0.151 < c.start && m >= c.start), `clip ${c.start}: starts inside "${w.w}" ${w.s}-${w.e}`);
        assert.ok(!(w.e - 0.151 > c.end && m <= c.end), `clip ${c.end}: ends inside "${w.w}" ${w.s}-${w.e}`);
      }
      assert.ok(atDip(lv, c.start) && atDip(lv, c.end), `clip ${c.start}-${c.end}: an edge is inside sound`);
    }
    const out = path.join(work, 'out');
    fs.mkdirSync(out);
    const jobs = planClips(res.clips, { input: video, info, words: res.words, shape: '9:16', captions: { style: 'pulse' }, srt: true, outDir: out, preset: 'ultrafast' });
    const done = await runAll(jobs);
    assert.ok(done.every((d) => d.ok), JSON.stringify(done));
    for (const d of done.filter((x) => x.output.endsWith('.mp4'))) {
      const cl = levelOfFile(d.output, work);
      const head = Array.from(cl.subarray(0, 25)).join(',');
      const tail = Array.from(cl.subarray(Math.max(0, cl.length - 25))).join(',');
      assert.ok(atDip(cl, 0.03), `${path.basename(d.output)}: starts inside sound; first 0.5 s in dB: ${head}`);
      assert.ok(atDip(cl, cl.length * FRAME - 0.05), `${path.basename(d.output)}: ends inside sound; last 0.5 s in dB: ${tail}`);
    }
    fs.rmSync(work, { recursive: true, force: true });
  });
}
