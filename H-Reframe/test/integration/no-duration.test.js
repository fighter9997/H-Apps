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
  fs.writeFileSync(mkv, ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-f', 'matroska', 'pipe:1']));
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('test files really have no length in their header', () => {
  assert.ok(['', 'N/A'].includes(headerDuration(webm)), `webm header duration: ${headerDuration(webm)}`);
  assert.ok(['', 'N/A'].includes(headerDuration(mkv)), `mkv header duration: ${headerDuration(mkv)}`);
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
