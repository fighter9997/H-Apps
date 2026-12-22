'use strict';
// Phone HDR video (HLG on iPhone, PQ on many Android phones) must not come
// out grey and washed out in the clips. Known colours are turned into real
// HLG and PQ video, cut into a clip, and read back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { planClips } = require('../../src/core/clips');
const { runAll } = require('../../src/core/runner');
const { probe, ffmpegPath, hasSdrFilters } = require('../../src/core/ffmpeg');

function ff(args) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}\n${r.stderr.toString()}`);
  return r.stdout;
}
const frame = (f, t) => ff(['-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'scale=36:64', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);

test('phone HDR video (HLG and PQ) keeps its colours in the clips', async (t) => {
  if (!(await hasSdrFilters())) {
    t.diagnostic('this ffmpeg has no zscale: HDR video is exported without colour conversion');
    assert.fail('ffmpeg on this system cannot convert HDR colours');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-hdr-'));
  const sdr = path.join(dir, 'bars.mp4');
  ff(['-f', 'lavfi', '-i', 'smptehdbars=s=640x360:d=3:r=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', sdr]);
  // The same clip without HDR, to compare against.
  const sInfo = await probe(sdr);
  const [ref] = planClips([{ id: 1, start: 0, end: 2, title: 'ref' }], { input: sdr, info: sInfo, shape: '9:16', outDir: dir, preset: 'ultrafast' });
  await runAll([ref]);
  const want = frame(ref.output, 1);
  for (const [kind, trc] of [['hlg', 'arib-std-b67'], ['pq', 'smpte2084']]) {
    const hdr = path.join(dir, `phone ${kind}.mov`);
    ff(['-i', sdr, '-vf', `zscale=tin=bt709:min=bt709:pin=bt709:t=linear:npl=100,format=gbrpf32le,zscale=p=bt2020:t=${trc}:m=bt2020nc:r=tv,format=yuv420p10le`,
      '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', '-color_primaries', 'bt2020', '-color_trc', trc, '-colorspace', 'bt2020nc', hdr]);
    const info = await probe(hdr);
    assert.equal(info.hdr, kind);
    assert.equal(info.toSdr, true);
    const [job] = planClips([{ id: 1, start: 0, end: 2, title: kind }], { input: hdr, info, shape: '9:16', outDir: dir, preset: 'ultrafast' });
    const [res] = await runAll([job]);
    assert.ok(res.ok, res.error);
    const got = frame(job.output, 1);
    let d = 0;
    for (let i = 0; i < want.length; i++) d += Math.abs(want[i] - got[i]);
    d /= want.length;
    assert.ok(d < 14, `${kind}: colours are off by ${d.toFixed(1)} on average (washed out)`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
