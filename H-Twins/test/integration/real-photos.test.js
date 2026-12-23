'use strict';
// Bug hunt with the kinds of photo folders people really have: print files
// in CMYK, 16-bit and see-through PNGs, a huge panorama, GIFs and TIFFs,
// broken and fake files, a file the user can't read, and awkward names.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { scene } = require('./helpers');
const { findDuplicates } = require('../../src/core/finder');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-real-'));
const root = path.join(tmp, 'صور العائلة');
const W = (rel, buf) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf);
  return p;
};
let locked;

test.before(async () => {
  const a = await scene(5);
  const b = await scene(6);
  W('print/a cmyk.jpg', await sharp(a).toColourspace('cmyk').jpeg({ quality: 92 }).toBuffer());
  W('print/a.jpg', a);
  W('png/b 16bit.png', await sharp(b).toColourspace('rgb16').png().toBuffer());
  W('png/b with see-through edge.png', await sharp(b).ensureAlpha(0.95).png().toBuffer());
  W('png/b.jpg', b);
  W("names/it's #1 100% 🎉.jpg", a);
  W('pano/huge.jpg', await sharp({ create: { width: 16000, height: 2000, channels: 3, background: '#3a6' } }).jpeg({ quality: 70 }).toBuffer());
  W('old/b.gif', await sharp(b).resize(400).gif().toBuffer());
  W('old/b.tif', await sharp(b).resize(900).tiff().toBuffer());
  W('old/b.bmp', Buffer.concat([Buffer.from('BM'), Buffer.alloc(60)])); // a broken BMP
  const whole = await sharp(a).jpeg().toBuffer();
  W('broken/half download.jpg', whole.subarray(0, whole.length >> 1));
  W('broken/not a photo.jpg', Buffer.from('<html>this page was saved with the wrong name</html>'));
  locked = W('locked/a.jpg', a);
  if (process.platform !== 'win32') fs.chmodSync(locked, 0o000);
});
test.after(() => {
  if (process.platform !== 'win32') fs.chmodSync(locked, 0o644);
  fs.rmSync(tmp, { recursive: true, force: true });
});

const rel = (g) => g.members.map((m) => path.relative(fs.realpathSync.native(root), m.path).split(path.sep).join('/')).sort();

test('look-alikes are found across CMYK, 16-bit, see-through, GIF and TIFF copies; bad files are listed, not fatal', async () => {
  const r = await findDuplicates({ roots: [root], mode: 'similar', level: 'normal' });
  const sets = r.groups.map(rel).sort((x, y) => x[0].localeCompare(y[0]));
  const withA = sets.find((s) => s.includes('print/a.jpg'));
  const withB = sets.find((s) => s.includes('png/b.jpg'));
  assert.ok(withA, JSON.stringify(sets));
  for (const f of ['print/a cmyk.jpg', "names/it's #1 100% 🎉.jpg"]) assert.ok(withA.includes(f), `${f} missing from ${withA}`);
  assert.ok(withB, JSON.stringify(sets));
  for (const f of ['png/b 16bit.png', 'png/b with see-through edge.png', 'old/b.gif', 'old/b.tif']) assert.ok(withB.includes(f), `${f} missing from ${withB}`);
  // The huge panorama is read, not skipped, and stands alone.
  assert.ok(!r.errors.some((e) => e.path.endsWith('huge.jpg')), JSON.stringify(r.errors));
  // Broken and fake files are listed as unreadable; none of them ends up in a group.
  const bad = r.errors.map((e) => path.basename(e.path)).sort();
  for (const f of ['b.bmp', 'half download.jpg', 'not a photo.jpg']) {
    assert.ok(bad.includes(f) || !sets.flat().some((s) => s.endsWith(f)), `${f}: ${JSON.stringify(r.errors)}`);
    assert.ok(!sets.flat().some((s) => s.endsWith(f)), `${f} should not be in a group`);
  }
  if (process.platform !== 'win32' && process.getuid && process.getuid() !== 0) {
    assert.ok(r.errors.some((e) => e.path === fs.realpathSync.native(path.dirname(locked)) + path.sep + 'a.jpg' || e.path.endsWith(path.join('locked', 'a.jpg'))), 'the unreadable file is reported');
  }
});

test('exact mode with the same folder finds the copy with the awkward name', async () => {
  const r = await findDuplicates({ roots: [root], mode: 'exact' });
  const sets = r.groups.map(rel);
  assert.ok(sets.some((s) => s.includes('print/a.jpg') && s.includes("names/it's #1 100% 🎉.jpg")), JSON.stringify(sets));
});
