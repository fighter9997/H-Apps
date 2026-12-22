'use strict';
// What the export screen is told when the run ends: done, cancelled part-way,
// or nothing made. A cancelled export used to come back as a normal result and
// the screen said "Your clips are ready (0)".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runAll, exportOutcome } = require('../../src/core/runner');

function srtJobs(dir, ids) {
  return ids.flatMap((id) => [
    { kind: 'srt', clipId: id, output: path.join(dir, `${id}.srt`), text: '1\n00:00:00,000 --> 00:00:01,000\nhi\n' },
  ]);
}

test('export: a cancel before anything ran says cancelled, not done', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-ex-'));
  const jobs = srtJobs(dir, ['a', 'b']);
  const ctrl = new AbortController();
  ctrl.abort();
  const results = await runAll(jobs, { signal: ctrl.signal });
  const o = exportOutcome(jobs, results, ctrl.signal.aborted);
  assert.equal(o.state, 'cancelled');
  assert.equal(o.made, 0);
  assert.equal(o.total, 2);
});

test('export: clips are counted once each, not once per file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-ex-'));
  // One clip = video + srt + cover; only the video decides whether it was made.
  const jobs = [
    { kind: 'video', clipId: 'a' }, { kind: 'srt', clipId: 'a' }, { kind: 'cover', clipId: 'a' },
    { kind: 'video', clipId: 'b' }, { kind: 'srt', clipId: 'b' }, { kind: 'cover', clipId: 'b' },
  ];
  const results = [{ ok: true }, { ok: true }, { ok: true }, { ok: false, error: 'x' }, { ok: true }, { ok: true }];
  assert.deepEqual(exportOutcome(jobs, results, false), { state: 'done', made: 1, total: 2 });
  // Every clip failed: the screen must not say the clips are ready.
  const bad = results.map(() => ({ ok: false, error: 'x' }));
  assert.equal(exportOutcome(jobs, bad, false).state, 'failed');
  // A cancel after the first clip: cancelled, with the one clip that was saved.
  const part = [{ ok: true }, { ok: true }, { ok: true }, { ok: false, cancelled: true }];
  assert.deepEqual(exportOutcome(jobs, part, false), { state: 'cancelled', made: 1, total: 2 });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('export: a run with only subtitle files counts its clips', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-ex-'));
  const jobs = srtJobs(dir, ['a']);
  const results = await runAll(jobs, {});
  assert.deepEqual(exportOutcome(jobs, results, false), { state: 'done', made: 1, total: 1 });
  fs.rmSync(dir, { recursive: true, force: true });
});
