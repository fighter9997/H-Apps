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
