'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { probe } = require('../../src/core/ffmpeg');
const { planExport, planPreview } = require('../../src/core/jobs');
const { runAll, runJob } = require('../../src/core/runner');
const { parseSubtitles } = require('../../src/core/captions');
const { ff, tmpDir, frameRgb, avgColor, diffRegion } = require('./helpers');

const root = tmpDir('h-reframe-it-');
// Folder and file names with spaces and Arabic, to catch path bugs.
const srcDir = path.join(root, 'مقاطع تجربة');
const outDir = path.join(root, 'النتائج');
fs.mkdirSync(srcDir);
fs.mkdirSync(outDir);

const wide = path.join(srcDir, 'فيديو عرضي 1.mp4');
const split = path.join(srcDir, 'left red right blue.mp4');
const phone = path.join(srcDir, 'phone rotated.mp4');
const silent = path.join(srcDir, 'silent 120fps.mp4');
const longOne = path.join(srcDir, 'long.mp4');

test.before(() => {
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=8', '-f', 'lavfi', '-i', 'sine=f=440:d=8', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', wide]);
  ff(['-f', 'lavfi', '-i', 'color=c=red:s=320x360:d=3', '-f', 'lavfi', '-i', 'color=c=blue:s=320x360:d=3', '-filter_complex', '[0:v][1:v]hstack', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', split]);
  // Recorded sideways with a rotation flag, like most phone videos.
  const flat = path.join(srcDir, 'flat.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', flat]);
  ff(['-display_rotation', '90', '-i', flat, '-c', 'copy', phone]);
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=120:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', silent]);
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=15:d=125', '-f', 'lavfi', '-i', 'sine=d=125', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', longOne]);
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function near(a, b, tol, msg) {
  assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} not within ${tol} of ${b}`);
}

test('probe reads size, length, audio and rotation', async () => {
  const w = await probe(wide);
  assert.equal(w.width, 640);
  assert.equal(w.height, 360);
  near(w.duration, 8, 0.1, 'duration');
  assert.equal(w.hasAudio, true);
  const p = await probe(phone);
  assert.equal(p.width, 360, 'rotated phone video should count as tall');
  assert.equal(p.height, 640);
  const s = await probe(silent);
  assert.equal(s.hasAudio, false);
  near(s.fps, 120, 0.5, 'fps');
  await assert.rejects(probe(path.join(srcDir, 'missing.mp4')));
});

test('exports every platform with the right size, length and sound, plus captions and thumbnails', async () => {
  const info = await probe(wide);
  const cues = parseSubtitles('1\n00:00:01,000 --> 00:00:04,000\nهلا بيكم، هذا أول اختبار\n\n2\n00:00:05,000 --> 00:00:07,000\nSecond caption\n');
  const jobs = planExport({
    input: wide, info, platforms: ['youtube', 'shorts', 'tiktok', 'reels', 'stories', 'feed', 'square'], framing: 'blur',
    cues, captionSize: 'medium', writeSrt: true, thumbnail: { time: 2, title: 'عنوان الفيديو' }, outDir, preset: 'ultrafast',
  });
  const seen = [];
  const results = await runAll(jobs, { onUpdate: (u) => seen.push(u.status) });
  assert.ok(results.every((r) => r.ok), JSON.stringify(results.filter((r) => !r.ok), null, 1));
  assert.ok(seen.includes('done'));
  const expect = { youtube: [1920, 1080], shorts: [1080, 1920], tiktok: [1080, 1920], reels: [1080, 1920], stories: [1080, 1920], feed: [1080, 1350], square: [1080, 1080] };
  for (const j of jobs.filter((x) => x.kind === 'video')) {
    const o = await probe(j.output);
    assert.deepEqual([o.width, o.height], expect[j.platform], j.platform);
    near(o.duration, 8, 0.15, `${j.platform} duration`);
    assert.equal(o.hasAudio, true, `${j.platform} audio`);
    assert.equal(o.videoCodec, 'h264');
    assert.equal(o.audioCodec, 'aac');
  }
  for (const j of jobs.filter((x) => x.kind === 'thumbnail')) {
    const o = await probe(j.output);
    const want = { '16:9': [1280, 720], '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080] }[j.ratio];
    assert.deepEqual([o.width, o.height], want, j.ratio);
  }
  const srt = jobs.find((j) => j.kind === 'srt' && j.platform === 'tiktok');
  assert.match(fs.readFileSync(srt.output, 'utf8'), /هلا بيكم/);
});

test('captions are burned in only while they are on', async () => {
  const info = await probe(wide);
  const dir = tmpDir('h-reframe-cap-');
  const cues = parseSubtitles('1\n00:00:01,000 --> 00:00:04,000\nهلا بيكم، هذا اختبار طويل للترجمة العربية\n');
  const [withCap] = planExport({ input: wide, info, platforms: ['tiktok'], framing: 'fit', cues, outDir: dir, baseName: 'with', preset: 'ultrafast' });
  const [noCap] = planExport({ input: wide, info, platforms: ['tiktok'], framing: 'fit', outDir: dir, baseName: 'without', preset: 'ultrafast' });
  await runJob(withCap);
  await runJob(noCap);
  const W = 270, H = 480;
  // Captions sit about 20% up from the bottom on tall videos.
  const y0 = Math.round(H * 0.68), y1 = Math.round(H * 0.82);
  const during = diffRegion(frameRgb(withCap.output, 2, W, H), frameRgb(noCap.output, 2, W, H), 0, y0, W, y1, W);
  const after = diffRegion(frameRgb(withCap.output, 6, W, H), frameRgb(noCap.output, 6, W, H), 0, y0, W, y1, W);
  assert.ok(during > 8, `caption should change the picture (diff ${during})`);
  assert.ok(after < 2, `no caption after it ends (diff ${after})`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('crop keeps the part the focus points at', async () => {
  const info = await probe(split);
  const dir = tmpDir('h-reframe-crop-');
  const W = 54, H = 96;
  for (const [focusX, want] of [[0, 'red'], [1, 'blue']]) {
    const [job] = planExport({ input: split, info, platforms: ['tiktok'], framing: 'crop', focusX, outDir: dir, baseName: want, preset: 'ultrafast' });
    await runJob(job);
    const [r, , b] = avgColor(frameRgb(job.output, 1, W, H), 0, 0, W, H, W);
    if (want === 'red') assert.ok(r > 180 && b < 60, `focus left should be red, got r${r} b${b}`);
    else assert.ok(b > 180 && r < 60, `focus right should be blue, got r${r} b${b}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('stories split a long video into 60 second parts, trim works, silent and 120fps sources work', async () => {
  const dir = tmpDir('h-reframe-long-');
  const info = await probe(longOne);
  const jobs = planExport({ input: longOne, info, platforms: ['stories'], framing: 'fit', outDir: dir, preset: 'ultrafast' });
  await runAll(jobs);
  const lens = [];
  for (const j of jobs) lens.push((await probe(j.output)).duration);
  assert.equal(lens.length, 3);
  near(lens[0], 60, 0.15, 'part 1');
  near(lens[1], 60, 0.15, 'part 2');
  near(lens[2], 5, 0.15, 'part 3');

  const [trimmed] = planExport({ input: longOne, info, platforms: ['square'], framing: 'fit', trimStart: 10, trimEnd: 22.5, outDir: dir, preset: 'ultrafast' });
  await runJob(trimmed);
  near((await probe(trimmed.output)).duration, 12.5, 0.15, 'trimmed');

  const sInfo = await probe(silent);
  const [s] = planExport({ input: silent, info: sInfo, platforms: ['youtube'], framing: 'blur', outDir: dir, preset: 'ultrafast' });
  await runJob(s);
  const so = await probe(s.output);
  assert.equal(so.hasAudio, false);
  near(so.fps, 60, 0.5, '120fps source is written at 60fps');

  const pInfo = await probe(phone);
  const [ph] = planExport({ input: phone, info: pInfo, platforms: ['youtube'], framing: 'fit', outDir: dir, preset: 'ultrafast' });
  await runJob(ph);
  const po = await probe(ph.output);
  assert.deepEqual([po.width, po.height], [1920, 1080]);
  // A tall picture inside a wide frame leaves black bars on the left and right.
  const px = frameRgb(ph.output, 1, 192, 108);
  const [lr, lg, lb] = avgColor(px, 0, 0, 40, 108, 192);
  assert.ok(lr + lg + lb < 30, 'left side should be a black bar');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a failed or cancelled run leaves no half-written file', async () => {
  const dir = tmpDir('h-reframe-fail-');
  const info = await probe(wide);
  const [job] = planExport({ input: wide, info, platforms: ['youtube'], framing: 'blur', outDir: dir, preset: 'medium' });
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), 300);
  const res = await runAll([job], { signal: ctrl.signal });
  assert.equal(res[0].ok, false);
  assert.equal(res[0].cancelled, true);
  assert.equal(fs.existsSync(job.output), false);
  const bad = { ...job, args: ['-i', path.join(dir, 'nope.mp4'), job.output] };
  await assert.rejects(runJob(bad), /ffmpeg failed/);
  assert.equal(fs.existsSync(job.output), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('preview frame renders at half size', async () => {
  const dir = tmpDir('h-reframe-prev-');
  const info = await probe(wide);
  const out = path.join(dir, 'p.png');
  const plan = planPreview({ input: wide, info, platform: 'feed', framing: 'blur', time: 2, cues: [{ start: 1, end: 3, text: 'نص' }], output: out });
  await runJob({ kind: 'preview', args: plan.args, files: plan.files, output: out, duration: 0 });
  const o = await probe(out);
  assert.deepEqual([o.width, o.height], [540, 676]);
  fs.rmSync(dir, { recursive: true, force: true });
});
