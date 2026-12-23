'use strict';
// Bug hunt with the kinds of files people really have: phone HDR HEVC,
// screen recordings with a changing frame rate, web downloads, old camera
// files, odd sizes, very short clips, awkward file names and broken files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { probe } = require('../../src/core/ffmpeg');
const { planExport } = require('../../src/core/jobs');
const { runAll } = require('../../src/core/runner');
const { ff, tmpDir } = require('./helpers');

const root = tmpDir('h-reframe-real-');
const src = path.join(root, 'ملفات حقيقية');
fs.mkdirSync(src);
const enc = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
const tone = (d) => ['-f', 'lavfi', '-i', `sine=f=300:d=${d}`];
const pic = (s, r, d) => ['-f', 'lavfi', '-i', `testsrc2=s=${s}:r=${r}:d=${d}`];

const files = {
  // iPhone: HEVC 10-bit with HDR colour tags, hvc1, rotated, 60fps.
  'iPhone HDR.mov': [...pic('640x360', 60, 3), ...tone(3), '-shortest', '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1',
    '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-x265-params', 'log-level=error', '-c:a', 'aac'],
  // Downloaded from the web.
  'web clip.webm': [...pic('640x360', 30, 3), ...tone(3), '-shortest', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-b:v', '300k', '-c:a', 'libopus'],
  // Old camera / phone.
  'old camera.avi': [...pic('320x240', 25, 3), ...tone(3), '-shortest', '-c:v', 'mjpeg', '-q:v', '8', '-c:a', 'pcm_s16le'],
  'old phone.3gp': [...pic('176x144', 15, 3), ...tone(3), '-shortest', '-c:v', 'mpeg4', '-c:a', 'aac', '-ar', '8000', '-ac', '1'],
  // Odd size from a laptop screen recording, frame rate changing.
  'screen 1366x767 vfr.mp4': [...pic('1366x767', 30, 4), '-vf', "setpts='if(lt(T,2),PTS,PTS*2)'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'],
  // Half a second.
  'very short.mp4': [...pic('640x360', 30, 0.5), ...tone(0.5), '-shortest', ...enc, '-c:a', 'aac'],
  // Awkward names.
  "it's #1 100% 🎉.mp4": [...pic('640x360', 30, 2), ...tone(2), '-shortest', ...enc, '-c:a', 'aac'],
  // Audio is 6-channel 48k, like a film rip.
  'surround.mkv': [...pic('640x360', 24, 2), '-f', 'lavfi', '-i', 'sine=d=2', '-shortest', ...enc, '-c:a', 'ac3', '-ac', '6'],
};

test.before(() => {
  for (const [name, args] of Object.entries(files)) ff([...args, path.join(src, name)]);
  // Held upright, like most phone videos: a rotation flag on a wide picture.
  const flat = path.join(root, 'flat.mov');
  fs.renameSync(path.join(src, 'iPhone HDR.mov'), flat);
  ff(['-display_rotation', '-90', '-i', flat, '-c', 'copy', '-tag:v', 'hvc1', path.join(src, 'iPhone HDR.mov')]);
  // A video cut off half way through, like an interrupted download.
  const whole = fs.readFileSync(path.join(src, 'very short.mp4'));
  fs.writeFileSync(path.join(src, 'broken download.mp4'), whole.subarray(0, Math.floor(whole.length / 3)));
  fs.writeFileSync(path.join(src, 'not a video.mp4'), 'this is text, not a video');
});
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

for (const name of Object.keys(files)) {
  test(`exports ${name} to TikTok and YouTube`, async () => {
    const input = path.join(src, name);
    const info = await probe(input);
    const out = tmpDir('h-reframe-out-');
    const jobs = planExport({ input, info, platforms: ['tiktok', 'youtube'], framing: 'blur', outDir: out, preset: 'ultrafast' });
    const res = await runAll(jobs);
    assert.ok(res.every((r) => r.ok), JSON.stringify(res.filter((r) => !r.ok), null, 1));
    for (const j of jobs.filter((x) => x.kind === 'video')) {
      const o = await probe(j.output);
      assert.deepEqual([o.width, o.height], j.platform === 'youtube' ? [1920, 1080] : [1080, 1920], `${name} ${j.platform}`);
      assert.equal(o.videoCodec, 'h264');
      assert.ok(Math.abs(o.duration - info.duration) < 0.3, `${name} ${j.platform}: ${o.duration} vs ${info.duration}`);
      assert.equal(o.hasAudio, info.hasAudio, `${name} ${j.platform} audio`);
    }
    fs.rmSync(out, { recursive: true, force: true });
  });
}

test('a broken or fake file gives a plain error, not a crash', async () => {
  for (const name of ['broken download.mp4', 'not a video.mp4']) {
    let err = null;
    try {
      const info = await probe(path.join(src, name));
      const out = tmpDir('h-reframe-bad-');
      const res = await runAll(planExport({ input: path.join(src, name), info, platforms: ['tiktok'], framing: 'fit', outDir: out, preset: 'ultrafast' }));
      if (!res.every((r) => r.ok)) err = new Error(res.find((r) => !r.ok).error);
    } catch (e) {
      err = e;
    }
    assert.ok(err, `${name} should fail`);
  }
});

// Phone HDR video must not come out grey and washed out. Known colours are
// turned into real HLG and PQ video, exported, and read back.
const { hasSdrFilters } = require('../../src/core/ffmpeg');
const { frameRgb } = require('./helpers');
test('phone HDR video (HLG and PQ) keeps its colours', async (t) => {
  if (!(await hasSdrFilters())) {
    // Said plainly in the test log, so a build without zscale can't pass quietly.
    t.diagnostic('this ffmpeg has no zscale: HDR video is exported without colour conversion');
    assert.fail('ffmpeg on this system cannot convert HDR colours');
  }
  const dir = tmpDir('h-reframe-hdr-');
  const sdr = path.join(dir, 'bars.mp4');
  ff(['-f', 'lavfi', '-i', 'smptehdbars=s=640x360:d=2:r=30', ...enc, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', sdr]);
  const want = frameRgb(sdr, 1, 64, 36);
  for (const [kind, trc] of [['hlg', 'arib-std-b67'], ['pq', 'smpte2084']]) {
    const hdr = path.join(dir, `phone ${kind}.mov`);
    ff(['-i', sdr, '-vf', `zscale=tin=bt709:min=bt709:pin=bt709:t=linear:npl=100,format=gbrpf32le,zscale=p=bt2020:t=${trc}:m=bt2020nc:r=tv,format=yuv420p10le`,
      '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', '-color_primaries', 'bt2020', '-color_trc', trc, '-colorspace', 'bt2020nc', hdr]);
    const info = await probe(hdr);
    assert.equal(info.hdr, kind);
    assert.equal(info.toSdr, true);
    const [job] = planExport({ input: hdr, info, platforms: ['youtube'], framing: 'fit', outDir: dir, baseName: kind, preset: 'ultrafast' });
    const [res] = await runAll([job]);
    assert.ok(res.ok, res.error);
    const got = frameRgb(job.output, 1, 64, 36);
    let d = 0;
    for (let i = 0; i < want.length; i++) d += Math.abs(want[i] - got[i]);
    d /= want.length;
    assert.ok(d < 14, `${kind}: colours are off by ${d.toFixed(1)} on average (washed out)`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

// An upright phone clip (rotation flag, odd size) made into wide, square and
// tall videos with every framing must keep its colours too, now that the
// colour conversion runs after the framing.
test('upright HDR phone clip keeps its colours in every shape and framing', async (t) => {
  if (!(await hasSdrFilters())) return t.skip('no zscale in this ffmpeg');
  const dir = tmpDir('h-reframe-hdr-rot-');
  const flat = path.join(dir, 'flat.mp4');
  ff(['-f', 'lavfi', '-i', 'smptehdbars=s=1366x766:d=2:r=30', ...enc, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', flat]);
  const sdr = path.join(dir, 'upright.mp4');
  ff(['-display_rotation', '-90', '-i', flat, '-c', 'copy', sdr]);
  const hlgFlat = path.join(dir, 'hlg flat.mov');
  ff(['-i', flat, '-vf', 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt2020:t=arib-std-b67:m=bt2020nc:r=tv,format=yuv420p10le',
    '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', hlgFlat]);
  const hlg = path.join(dir, 'upright hlg.mov');
  ff(['-display_rotation', '-90', '-i', hlgFlat, '-c', 'copy', '-tag:v', 'hvc1', hlg]);
  const [si, hi] = [await probe(sdr), await probe(hlg)];
  assert.deepEqual([hi.width, hi.height, hi.hdr, hi.toSdr], [766, 1366, 'hlg', true]);
  for (const framing of ['blur', 'crop', 'fit']) {
    const plan = (input, info, baseName) => planExport({ input, info, platforms: ['youtube', 'square', 'tiktok'], framing, outDir: dir, baseName, preset: 'ultrafast' });
    const a = plan(sdr, si, `sdr ${framing}`);
    const b = plan(hlg, hi, `hlg ${framing}`);
    const res = await runAll([...a, ...b]);
    assert.ok(res.every((r) => r.ok), JSON.stringify(res.filter((r) => !r.ok)));
    for (let i = 0; i < a.length; i++) {
      const o = await probe(b[i].output);
      const want = frameRgb(a[i].output, 1, 48, 48);
      const got = frameRgb(b[i].output, 1, 48, 48);
      let d = 0;
      for (let k = 0; k < want.length; k++) d += Math.abs(want[k] - got[k]);
      d /= want.length;
      assert.ok(d < 14, `${framing} ${a[i].platform} ${o.width}x${o.height}: colours off by ${d.toFixed(1)}`);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

// Tagged as HDR (PQ) but with no colour primaries or matrix in the file.
// Before, zscale stopped with "no path between colorspaces" and nothing
// could be exported, preview included.
test('HDR file with missing colour tags still exports, previews and thumbnails', async (t) => {
  if (!(await hasSdrFilters())) return t.skip('no zscale in this ffmpeg');
  const dir = tmpDir('h-reframe-hdr-tags-');
  const bars = path.join(dir, 'bars.mp4');
  ff(['-f', 'lavfi', '-i', 'smptehdbars=s=640x360:d=2:r=30', ...enc, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', bars]);
  for (const [name, bsf] of [['no tags.mp4', 'colour_primaries=2:matrix_coefficients=2'], ['no matrix.mp4', 'colour_primaries=9:matrix_coefficients=2'], ['no primaries.mp4', 'colour_primaries=2:matrix_coefficients=9']]) {
    const input = path.join(dir, name);
    ff(['-i', bars, '-c', 'copy', '-bsf:v', `h264_metadata=transfer_characteristics=16:${bsf}`, input]);
    const info = await probe(input);
    assert.equal(info.hdr, 'pq', name);
    const jobs = planExport({ input, info, platforms: ['youtube', 'tiktok'], framing: 'blur', thumbnail: { time: 1 }, outDir: dir, baseName: name, preset: 'ultrafast' });
    const res = await runAll(jobs);
    assert.ok(res.every((r) => r.ok), `${name}: ${JSON.stringify(res.filter((r) => !r.ok))}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
