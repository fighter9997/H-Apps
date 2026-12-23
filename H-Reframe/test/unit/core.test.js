'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { videoFilter, clamp01 } = require('../../src/core/filters');
const { parseSubtitles, shiftCues, captionsToAss, titleToAss, cuesToSrt, assTime, decodeSubtitleFile, cutText } = require('../../src/core/captions');
const { PLATFORMS, getPlatform, captionLayout } = require('../../src/core/presets');
const { planExport, planPreview, splitRange, safeName } = require('../../src/core/jobs');
const { summarize, unpacked } = require('../../src/core/ffmpeg');

test('every platform has even sizes and a label in both languages', () => {
  for (const p of PLATFORMS) {
    assert.equal(p.width % 2, 0);
    assert.equal(p.height % 2, 0);
    assert.ok(p.label.en && p.label.ar && p.file);
    assert.equal(safeName(p.file), p.file);
  }
  assert.throws(() => getPlatform('nope'));
});

test('filters build for every framing and reject bad input', () => {
  for (const framing of ['blur', 'crop', 'fit']) {
    const f = videoFilter({ width: 1080, height: 1920, framing });
    assert.match(f, /\[v\]$/);
    assert.match(f, /format=yuv420p/);
  }
  assert.match(videoFilter({ width: 1080, height: 1920, framing: 'crop', focusX: 0 }), /\*0\.0000/);
  assert.match(videoFilter({ width: 1080, height: 1920, framing: 'crop', focusX: 9 }), /\*1\.0000/);
  assert.throws(() => videoFilter({ width: 1081, height: 1920 }));
  assert.throws(() => videoFilter({ width: 1080, height: 1920, framing: 'zoom' }));
  assert.throws(() => videoFilter({ width: 1080, height: 1920, framing: 'fit', barColor: 'red;rm' }));
  assert.equal(clamp01('x'), 0.5);
  assert.match(videoFilter({ width: 1080, height: 1920, fps: 60 }), /fps=60/);
});

// HDR colour conversion works in 32-bit float, so it is by far the slowest
// part. It must run on the picture after it is framed (never bigger than the
// output), not on a 4K phone frame: an upright iPhone clip made into a 16:9
// or square video took about 3.5 times longer before.
test('HDR colours are converted on the framed picture, not the full-size source', () => {
  const sizes = [[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350]];
  for (const [W, H] of sizes) {
    for (const framing of ['blur', 'crop', 'fit']) {
      const f = videoFilter({ width: W, height: H, framing, hdr: true });
      const branches = f.split(';').filter((b) => b.includes('tonemap'));
      assert.ok(branches.length >= 1, `${framing} ${W}x${H}: no tonemap in ${f}`);
      for (const b of branches) {
        const before = b.slice(0, b.indexOf('zscale'));
        const sized = before.match(/scale=(\d+):(\d+)/g) || [];
        assert.ok(sized.length >= 1, `${framing} ${W}x${H}: colours converted before the picture is sized: ${b}`);
        for (const m of sized) {
          const [, w, h] = m.match(/(\d+):(\d+)/).map(Number);
          assert.ok(w <= W && h <= H, `${framing} ${W}x${H}: converted at ${w}x${h}`);
        }
        if (framing === 'crop') assert.match(before, /crop=/, 'crop happens before the conversion');
      }
      assert.doesNotMatch(f, /scale=w=/, 'no full-size step before framing');
    }
  }
  assert.doesNotMatch(videoFilter({ width: 1080, height: 1920, framing: 'blur' }), /zscale|tonemap/, 'normal video is left alone');
});

// A file can say "HDR" (PQ or HLG) and not say which colours or matrix it
// uses. zscale then stops with "no path between colorspaces" and the whole
// export fails; such a file exported (if greyish) before HDR support.
test('HDR with missing colour tags assumes the usual phone values (BT.2020)', () => {
  const untagged = videoFilter({ width: 1080, height: 1920, framing: 'fit', hdr: true, colors: { primaries: null, matrix: null } });
  assert.match(untagged, /zscale=[^,]*pin=bt2020[^,]*:p=bt2020/);
  assert.match(untagged, /zscale=[^,]*min=bt2020nc[^,]*:m=bt2020nc/);
  const tagged = videoFilter({ width: 1080, height: 1920, framing: 'fit', hdr: true, colors: { primaries: 'bt2020', matrix: 'bt2020nc' } });
  assert.doesNotMatch(tagged, /pin=|min=/, 'tags in the file are used as they are');
  const s = summarize({ streams: [{ codec_type: 'video', width: 640, height: 360, color_transfer: 'smpte2084', color_primaries: 'unknown' }], format: { duration: '2' } });
  assert.equal(s.hdr, 'pq');
  assert.deepEqual(s.colors, { primaries: null, matrix: null });
  const t = summarize({ streams: [{ codec_type: 'video', width: 640, height: 360, color_transfer: 'arib-std-b67', color_primaries: 'bt2020', color_space: 'bt2020nc' }], format: { duration: '2' } });
  assert.deepEqual(t.colors, { primaries: 'bt2020', matrix: 'bt2020nc' });
});

test('reads SRT and VTT, including Arabic, BOM and CRLF', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\nهلا بيكم\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n<i>Second</i> line\r\nmore\r\n';
  const cues = parseSubtitles(srt);
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], { start: 1, end: 2.5, text: 'هلا بيكم' });
  assert.equal(cues[1].text, 'Second line\nmore');
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000 align:center\nHi\n\n1:00:00.5 --> 1:00:01.000\nLate\n';
  const v = parseSubtitles(vtt);
  assert.equal(v[0].start, 1);
  assert.equal(v[1].start, 3600.5);
  assert.deepEqual(parseSubtitles('nothing here'), []);
  assert.deepEqual(parseSubtitles('1\n00:00:05,000 --> 00:00:01,000\nbackwards\n'), []);
  assert.throws(() => parseSubtitles(null));
});

test('shifts cues into a part and cuts them at the edges', () => {
  const cues = [{ start: 55, end: 65, text: 'a' }, { start: 70, end: 71, text: 'b' }, { start: 1, end: 2, text: 'c' }];
  assert.deepEqual(shiftCues(cues, 60, 60), [{ start: 0, end: 5, text: 'a' }, { start: 10, end: 11, text: 'b' }]);
});

test('ASS output escapes braces and keeps Arabic text', () => {
  const p = getPlatform('tiktok');
  const ass = captionsToAss([{ start: 0, end: 1.234, text: 'نص {bad}\\N\nسطر' }], p);
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /PlayResY: 1920/);
  assert.match(ass, /Dialogue: 0,0:00:00.00,0:00:01.23,Cap,,0,0,0,,\u200Fنص ｛bad｝⧵N\\N\u200Fسطر/);
  assert.match(titleToAss('عنوان', getPlatform('youtube')), /Title,,0,0,0,,\u200Fعنوان/);
  assert.equal(assTime(3725.5), '1:02:05.50');
  assert.equal(cuesToSrt([{ start: 1, end: 2.5, text: 'x' }]), '1\n00:00:01,000 --> 00:00:02,500\nx\n');
  const big = captionsToAss([], p, { size: 'large' });
  const small = captionsToAss([], p, { size: 'small' });
  assert.notEqual(big, small);
  assert.ok(captionLayout(p).marginV > captionLayout(getPlatform('youtube')).marginV);
});

test('splits long videos into parts', () => {
  assert.deepEqual(splitRange(0, 30, 60), [{ start: 0, end: 30 }]);
  assert.deepEqual(splitRange(0, 130, 60), [{ start: 0, end: 60 }, { start: 60, end: 120 }, { start: 120, end: 130 }]);
  assert.deepEqual(splitRange(0, 120.5, 60), [{ start: 0, end: 60 }, { start: 60, end: 120.5 }]);
  assert.deepEqual(splitRange(10, 20, undefined), [{ start: 10, end: 20 }]);
});

test('safe file names', () => {
  assert.equal(safeName('a/b:c*?.'), 'a b c');
  assert.equal(safeName(''), 'video');
  assert.equal(safeName('فيديو العيد'), 'فيديو العيد');
});

const info = { width: 1920, height: 1080, duration: 130, fps: 30, hasAudio: true };

test('plans one file per platform, parts for stories, thumbnails per shape', () => {
  const outDir = path.join(os.tmpdir(), 'h-reframe-plan-test');
  const jobs = planExport({
    input: '/videos/my clip.mov', info, platforms: ['youtube', 'tiktok', 'reels', 'stories'], framing: 'blur',
    cues: [{ start: 1, end: 2, text: 'hi' }], writeSrt: true, thumbnail: { time: 5, title: 'عنوان' }, outDir,
  });
  const videos = jobs.filter((j) => j.kind === 'video');
  assert.equal(videos.length, 6); // youtube, tiktok, reels, stories x3
  assert.deepEqual(videos.filter((j) => j.platform === 'stories').map((j) => j.part), [1, 2, 3]);
  assert.ok(videos.every((j) => j.files['captions.ass'] || j.platform === 'stories'));
  assert.ok(videos.find((j) => j.platform === 'stories' && j.part === 1).files['captions.ass']);
  assert.ok(!videos.find((j) => j.platform === 'stories' && j.part === 2).files['captions.ass']);
  const thumbs = jobs.filter((j) => j.kind === 'thumbnail');
  assert.deepEqual(thumbs.map((j) => j.ratio), ['16:9', '9:16']);
  assert.ok(thumbs[0].args.join(' ').includes('scale=1280:720'));
  assert.equal(jobs.filter((j) => j.kind === 'srt').length, 3);
  const names = jobs.map((j) => path.basename(j.output));
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes('my clip - TikTok.mp4'));
  assert.ok(names.includes('my clip - Stories part 2.mp4'));
  for (const j of videos) {
    assert.ok(j.args.includes('-map') && j.args.includes('0:a:0'));
    assert.ok(j.args.includes('+faststart'));
  }
});

test('trim, no audio and input checks', () => {
  const jobs = planExport({ input: '/v.mp4', info: { ...info, hasAudio: false }, platforms: ['square'], framing: 'crop', trimStart: 10, trimEnd: 20, outDir: os.tmpdir() });
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0].args.slice(0, 2), ['-ss', '10.000']);
  assert.ok(jobs[0].args.includes('-an'));
  assert.equal(jobs[0].duration, 10);
  assert.throws(() => planExport({ input: '/v.mp4', info, platforms: [], outDir: '/x' }), /at least one/);
  assert.throws(() => planExport({ input: '/v.mp4', info, platforms: ['square'], outDir: '/x', trimStart: 50, trimEnd: 50.2 }), /half a second/);
  assert.throws(() => planExport({ info, platforms: ['square'], outDir: '/x' }), /No video/);
  assert.throws(() => planExport({ input: '/v.mp4', info, platforms: ['square'] }), /output folder/);
});

test('preview plan is half size and shows a caption only when one is near', () => {
  const p = planPreview({ input: '/v.mp4', info, platform: 'tiktok', framing: 'blur', time: 1, cues: [], output: 'p.png' });
  assert.match(p.args.join(' '), /scale=540:960/);
  assert.deepEqual(p.files, {});
  const q = planPreview({ input: '/v.mp4', info, platform: 'tiktok', framing: 'blur', time: 1, cues: [{ start: 2, end: 3, text: 'x' }], output: 'p.png' });
  assert.ok(q.files['captions.ass']);
});

test('probe summary handles rotated phone video and missing audio', () => {
  const s = summarize({
    format: { duration: '12.5' },
    streams: [{ codec_type: 'video', width: 1920, height: 1080, avg_frame_rate: '30000/1001', side_data_list: [{ rotation: -90 }] }],
  });
  assert.deepEqual([s.width, s.height, s.hasAudio, s.duration], [1080, 1920, false, 12.5]);
  assert.ok(Math.abs(s.fps - 29.97) < 0.01);
  assert.throws(() => summarize({ streams: [{ codec_type: 'audio' }] }), /No video/);
  assert.equal(unpacked('/a/app.asar/node_modules/x'), '/a/app.asar.unpacked/node_modules/x');
  assert.equal(unpacked('C:\\a\\app.asar\\x'), 'C:\\a\\app.asar.unpacked\\x');
});

test('an Arabic subtitle file saved as Windows-1256 or UTF-16 reads as Arabic, not broken letters', () => {
  const ar1256 = Buffer.from([0xC7, 0xE1, 0xD3, 0xE1, 0xC7, 0xE3]);
  assert.equal(decodeSubtitleFile(ar1256), 'السلام');
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('مرحبا', 'utf16le')]);
  assert.equal(decodeSubtitleFile(u16), 'مرحبا');
  assert.equal(decodeSubtitleFile(Buffer.from('\uFEFFهلا', 'utf8')), 'هلا');
  assert.equal(decodeSubtitleFile(Buffer.from([0x63, 0x61, 0x66, 0xE9])), 'café');
});

test('Arabic caption lines start right to left, and libass finds each line direction', () => {
  const p = require('../../src/core/presets').PLATFORMS[0];
  const ass = captionsToAss([{ start: 0, end: 1, text: 'YouTube اليوم،\nHello' }], p);
  const style = ass.split('\n').find((l) => l.startsWith('Style: Cap'));
  assert.ok(style.endsWith(',-1'), style);
  const dlg = ass.split('\n').find((l) => l.startsWith('Dialogue'));
  assert.ok(dlg.endsWith(',,\u200FYouTube اليوم،\\NHello'), dlg);
  const title = titleToAss('عنوان 2026!', p).split('\n').find((l) => l.startsWith('Dialogue'));
  assert.ok(title.endsWith(',,\u200Fعنوان 2026!'), title);
});

test('cutting a long name or caption never splits an emoji', () => {
  assert.equal(cutText('ab😀c', 3), 'ab😀');
  assert.equal(safeName('x'.repeat(79) + '😀😀'), 'x'.repeat(79) + '😀');
  assert.ok(!/[\uD800-\uDFFF]/.test(safeName('y'.repeat(79) + '😀').replace(/😀/g, '')));
});
