'use strict';
// Screen recordings and files saved by browsers are often webm/mkv written
// as a stream, so their header has no length. The app must still export them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { probe, ffprobePath } = require('../../src/core/ffmpeg');
const { planExport, planPreview } = require('../../src/core/jobs');
const { runAll, runJob } = require('../../src/core/runner');
const { ff, tmpDir } = require('./helpers');

const root = tmpDir('h-reframe-nodur-');
const webm = path.join(root, 'screen recording.webm');
const mkv = path.join(root, 'browser save.mkv');
// The picture stops before the sound, or the sound before the picture
// (a muted microphone, a frozen screen share).
const shortPicture = path.join(root, 'picture stops early.webm');
const shortSound = path.join(root, 'sound stops early.webm');
// A long recording, to see the length being measured and to cancel it.
const long = path.join(root, 'long recording.webm');
// Chrome's recorder stamps frames to the millisecond, so ffprobe guesses
// 1000 fps for what is really about 30.
const chrome = path.join(root, 'chrome recording.webm');

function headerDuration(file) {
  const r = spawnSync(ffprobePath(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8' });
  return r.stdout.trim();
}

function near(a, b, tol, msg) {
  assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} not within ${tol} of ${b}`);
}

test.before(() => {
  // Written to a pipe, so ffmpeg cannot go back and fill in the length.
  fs.writeFileSync(webm, ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-shortest', '-c:v', 'libvpx', '-deadline', 'realtime', '-b:v', '500k', '-c:a', 'libopus', '-f', 'webm', 'pipe:1']));
  const vp8 = ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-f', 'webm', 'pipe:1'];
  fs.writeFileSync(shortPicture, ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=3', '-f', 'lavfi', '-i', 'sine=d=6', ...vp8]));
  fs.writeFileSync(shortSound, ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=6', '-f', 'lavfi', '-i', 'sine=d=3', ...vp8]));
  fs.writeFileSync(chrome, ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=d=4',
    '-vf', "settb=1/1000,setpts='(N/30+random(0)*0.025)/TB'", '-fps_mode', 'passthrough', '-enc_time_base', '1/1000', ...vp8]));
  const piece = path.join(root, 'piece.webm');
  fs.writeFileSync(piece, ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=2', '-f', 'lavfi', '-i', 'sine=d=2', '-shortest', ...vp8]));
  const list = path.join(root, 'list.txt');
  fs.writeFileSync(list, Array(150).fill("file 'piece.webm'").join('\n'));
  fs.writeFileSync(long, ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-f', 'webm', 'pipe:1']));
  fs.writeFileSync(mkv, ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-f', 'matroska', 'pipe:1']));
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('test files really have no length in their header', () => {
  for (const f of [webm, mkv, shortPicture, shortSound, long, chrome]) {
    assert.ok(['', 'N/A'].includes(headerDuration(f)), `${path.basename(f)} header duration: ${headerDuration(f)}`);
  }
});

test('the length is the longer of picture and sound, as in a normal file', async () => {
  // Exporting the shorter one would silently cut the end off.
  near((await probe(shortPicture)).duration, 6, 0.15, 'picture stops early');
  near((await probe(shortSound)).duration, 6, 0.15, 'sound stops early');
});

test('a long recording shows how far the measuring has got, and can be cancelled', async () => {
  const seen = [];
  const info = await probe(long, { onMeasure: (s) => seen.push(s) });
  near(info.duration, 302, 4, 'long recording');
  assert.ok(seen.length >= 3, `progress updates: ${seen}`);
  assert.ok(seen.every((s, i) => s > 0 && s <= 306 && (i === 0 || s >= seen[i - 1])), `progress only moves forward: ${seen}`);

  const ctrl = new AbortController();
  let updates = 0;
  const started = Date.now();
  await assert.rejects(probe(long, { signal: ctrl.signal, onMeasure: () => { updates++; ctrl.abort(); } }), (e) => e.cancelled === true);
  assert.ok(updates >= 1);
  assert.ok(Date.now() - started < 5000, 'cancel stops at once');
  await assert.rejects(probe(long, { signal: AbortSignal.abort() }), (e) => e.cancelled === true);
});

test('a Chrome recording at a real 30 fps is not doubled to 60 fps', async () => {
  const info = await probe(chrome);
  assert.ok(info.fps > 25 && info.fps < 35, `measured fps ${info.fps}`);
  const outDir = path.join(root, 'out-chrome');
  fs.mkdirSync(outDir);
  const jobs = planExport({ input: chrome, info, platforms: ['tiktok'], framing: 'blur', outDir, preset: 'ultrafast' });
  const [res] = await runAll(jobs);
  assert.ok(res.ok, res.error);
  const o = await probe(jobs[0].output);
  assert.ok(o.fps > 25 && o.fps <= 30.5, `output fps ${o.fps}`);
  near(o.duration, 4, 0.2, 'output duration');
});

test('probe finds the real length of a webm/mkv with no length in its header', async () => {
  const w = await probe(webm);
  near(w.duration, 4, 0.15, 'webm duration');
  assert.equal(w.hasAudio, true);
  const m = await probe(mkv);
  near(m.duration, 3, 0.15, 'mkv duration');
});

test('exports such a webm with moving progress that ends at 100%', async () => {
  const info = await probe(webm);
  const outDir = path.join(root, 'out1');
  fs.mkdirSync(outDir);
  const jobs = planExport({ input: webm, info, platforms: ['tiktok'], framing: 'blur', outDir, preset: 'ultrafast' });
  const progress = [];
  const statuses = [];
  const results = await runAll(jobs, { onUpdate: (u) => { statuses.push(u.status); if (u.status === 'running' && u.progress > 0) progress.push(u.progress); } });
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
  assert.ok(progress.length >= 1, 'progress should move during the export');
  assert.ok(progress.every((p) => p > 0 && p <= 1), `progress in range: ${progress}`);
  assert.equal(statuses[statuses.length - 1], 'done');
  const o = await probe(jobs[0].output);
  assert.deepEqual([o.width, o.height], [1080, 1920]);
  near(o.duration, 4, 0.2, 'output duration');
  assert.equal(o.hasAudio, true);
});

test('trims, previews and thumbnails such an mkv', async () => {
  const info = await probe(mkv);
  const outDir = path.join(root, 'out2');
  fs.mkdirSync(outDir);
  const jobs = planExport({ input: mkv, info, platforms: ['square'], framing: 'fit', trimStart: 1, trimEnd: 2.5, thumbnail: { time: 2 }, outDir, preset: 'ultrafast' });
  const results = await runAll(jobs);
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
  const v = jobs.find((j) => j.kind === 'video');
  near((await probe(v.output)).duration, 1.5, 0.15, 'trimmed duration');
  assert.ok(fs.statSync(jobs.find((j) => j.kind === 'thumbnail').output).size > 0);
  const out = path.join(root, 'preview.jpg');
  const plan = planPreview({ input: mkv, info, platform: 'shorts', framing: 'crop', time: 2.5, output: out });
  assert.equal(plan.args[1], '2.500', 'preview time should not be pulled back to 0');
  await runJob({ kind: 'preview', args: plan.args, files: plan.files, output: out, duration: 0 });
  assert.ok(fs.statSync(out).size > 0);
});
