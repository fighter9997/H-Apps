'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { scene } = require('./helpers');
const { findDuplicates } = require('../../src/core/finder');
const { moveToTrash } = require('../../src/core/trash');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-int-'));
const root = path.join(tmp, 'صوري');
const other = path.join(tmp, 'outside');
const fakeTrash = path.join(tmp, 'trash');

const W = (rel, buf) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf);
  return p;
};

test.before(async () => {
  fs.mkdirSync(other, { recursive: true });
  fs.mkdirSync(fakeTrash);
  const a = await scene(11);
  const b = await scene(22);
  const c = await scene(33);
  W('trip/a.jpg', a);
  W('backup/a copy.jpg', a); // exact copy
  W('backup/old/a (2).jpg', a); // exact copy
  W('whatsapp/a-small.jpg', await sharp(a).resize(800).jpeg({ quality: 60 }).toBuffer()); // look-alike
  W('trip/a.png', await sharp(a).resize(1000).png().toBuffer()); // look-alike, another format
  W('trip/b.jpg', b);
  W('trip/b-edit.webp', await sharp(b).modulate({ brightness: 1.1 }).webp().toBuffer()); // look-alike
  // A copy that is stored on its side but marked "rotate 90°" in EXIF: it still shows the same.
  W('phone/b-rotated.jpg', await sharp(b).rotate(-90).withMetadata({ orientation: 6 }).jpeg({ quality: 90 }).toBuffer());
  W('trip/c.jpg', c); // alone
  W('raw/IMG_1.dng', Buffer.from('fake raw data 123'));
  W('raw/IMG_1 copy.dng', Buffer.from('fake raw data 123'));
  W('notes.txt', Buffer.from('fake raw data 123'));
  fs.writeFileSync(path.join(other, 'a.jpg'), a); // same photo but outside the picked folder
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const names = (g) => g.members.map((m) => path.relative(root, m.path).split(path.sep).join('/')).sort();
const rootReal = () => fs.realpathSync.native(root);
const rel = (g) => g.members.map((m) => path.relative(rootReal(), m.path).split(path.sep).join('/')).sort();

test('exact mode finds only byte-for-byte copies, inside the folder only', async () => {
  const r = await findDuplicates({ roots: [root], mode: 'exact' });
  assert.equal(r.scanned, 11);
  const sets = r.groups.map(rel).sort();
  assert.deepEqual(sets, [
    ['backup/a copy.jpg', 'backup/old/a (2).jpg', 'trip/a.jpg'],
    ['raw/IMG_1 copy.dng', 'raw/IMG_1.dng'],
  ]);
  assert.ok(r.groups.every((g) => g.kind === 'exact'));
  void names;
});

test('look-alike mode groups resized, re-saved, edited and rotated versions', async () => {
  const r = await findDuplicates({ roots: [root], mode: 'similar', level: 'normal' });
  const sets = r.groups.map(rel).sort((x, y) => x[0].localeCompare(y[0]));
  assert.deepEqual(sets, [
    ['backup/a copy.jpg', 'backup/old/a (2).jpg', 'trip/a.jpg', 'trip/a.png', 'whatsapp/a-small.jpg'],
    ['phone/b-rotated.jpg', 'trip/b-edit.webp', 'trip/b.jpg'],
    ['raw/IMG_1 copy.dng', 'raw/IMG_1.dng'],
  ]);
  const ga = r.groups.find((g) => g.members.length === 5);
  assert.equal(ga.kind, 'similar');
  // sizes are known for every decoded photo, with orientation applied
  const rot = r.groups.flatMap((g) => g.members).find((m) => m.name === 'b-rotated.jpg');
  assert.deepEqual([rot.width, rot.height], [1600, 1200]);
  assert.ok(ga.members.every((m) => m.width > 0));
  assert.equal(r.errors.length, 0);
});

test('two folders that overlap are scanned once', async () => {
  const r = await findDuplicates({ roots: [path.join(root, 'trip'), root], mode: 'exact' });
  assert.equal(r.scanned, 11);
});

test('the cache makes the second scan reuse fingerprints', async () => {
  const cache = new Map();
  const first = await findDuplicates({ roots: [root], mode: 'similar', cache });
  assert.ok(cache.size >= 8);
  const before = JSON.stringify([...cache.entries()]);
  const second = await findDuplicates({ roots: [root], mode: 'similar', cache });
  assert.equal(JSON.stringify([...cache.entries()]), before);
  assert.deepEqual(second.groups.map(rel), first.groups.map(rel));
});

test('scan can be cancelled', async () => {
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(findDuplicates({ roots: [root], signal: ac.signal }), /Cancelled/);
});

function ctxOf(r) {
  return { roots: r.roots, byId: new Map(r.files.map((f) => [f.id, f])), groups: r.groups };
}

// The fake Trash stands for a drive that has one, on every system.
const onTrashDrive = { canTrash: async () => true };
const fakeTrashItem = async (p) => {
  fs.renameSync(p, path.join(fakeTrash, `${Date.now()}-${path.basename(p)}`));
};

test('moving to trash: refuses anything unsafe, moves only what is marked', async () => {
  const r = await findDuplicates({ roots: [root], mode: 'exact' });
  const ctx = ctxOf(r);
  const g = r.groups.find((x) => x.members.length === 3);
  const [keep, d1, d2] = g.members;

  // Every photo of a group: refused, nothing moves.
  await assert.rejects(moveToTrash(g.members.map((m) => m.id), ctx, fakeTrashItem, onTrashDrive), /keep at least one/);
  for (const m of g.members) assert.ok(fs.existsSync(m.path));

  // A photo changed after the scan is left alone.
  fs.appendFileSync(d2.path, 'x');
  // A photo whose recorded path was swapped for one outside the folder is refused.
  const raw = r.groups.find((x) => x.members[0].ext === 'dng');
  const swapped = raw.members[1];
  const outsideFile = path.join(other, 'a.jpg');
  const st = fs.statSync(outsideFile);
  Object.assign(swapped, { path: outsideFile, size: st.size, mtimeMs: Math.round(st.mtimeMs) });

  const res = await moveToTrash([d1.id, d2.id, swapped.id], ctx, fakeTrashItem, onTrashDrive);
  assert.deepEqual(res.moved.map((m) => m.id), [d1.id]);
  assert.deepEqual(res.failed.map((f) => [f.id, f.reason]).sort(), [[d2.id, 'changed'], [swapped.id, 'outside']].sort());
  assert.equal(fs.existsSync(d1.path), false);
  assert.ok(fs.existsSync(d2.path));
  assert.ok(fs.existsSync(keep.path));
  assert.ok(fs.existsSync(outsideFile));
  assert.equal(fs.readdirSync(fakeTrash).length, 1);

  // After d1 went, d2 is the only other one; trashing d2 and keep together is refused.
  await assert.rejects(moveToTrash([keep.id, d2.id], ctx, fakeTrashItem, onTrashDrive), /keep at least one/);
});

test('if the trash fails, the photo stays and is never deleted for good', async () => {
  const r = await findDuplicates({ roots: [root], mode: 'exact' });
  const ctx = ctxOf(r);
  const g = r.groups.find((x) => x.members[0].ext === 'dng');
  const victim = g.members[0];
  const res = await moveToTrash([victim.id], ctx, async () => { throw new Error('no trash on this drive'); }, onTrashDrive);
  assert.equal(res.moved.length, 0);
  assert.equal(res.failed[0].reason, 'trash-failed');
  assert.ok(fs.existsSync(victim.path));
});

test('a file replaced by a link after the scan is refused', { skip: process.platform === 'win32' && 'symlinks need admin rights on Windows' }, async () => {
  const r = await findDuplicates({ roots: [root], mode: 'exact' });
  const ctx = ctxOf(r);
  const g = r.groups.find((x) => x.members[0].ext === 'dng');
  const victim = g.members[0];
  const keepBytes = fs.readFileSync(victim.path);
  fs.rmSync(victim.path);
  fs.symlinkSync(path.join(other, 'a.jpg'), victim.path);
  const res = await moveToTrash([victim.id], ctx, fakeTrashItem, onTrashDrive);
  assert.equal(res.moved.length, 0);
  assert.equal(res.failed[0].reason, 'not-a-file');
  assert.ok(fs.existsSync(path.join(other, 'a.jpg')));
  fs.rmSync(victim.path);
  fs.writeFileSync(victim.path, keepBytes);
});

test('on macOS, iPhone HEIC photos are matched with their JPEG copies', { skip: process.platform !== 'darwin' && 'HEIC decoding uses macOS sips' }, async () => {
  const { execFileSync } = require('node:child_process');
  const dir = path.join(tmp, 'heic');
  fs.mkdirSync(dir);
  const jpg = path.join(dir, 'IMG_0001.jpg');
  fs.writeFileSync(jpg, await scene(77));
  execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', jpg, '--out', path.join(dir, 'IMG_0001.HEIC')]);
  fs.writeFileSync(path.join(dir, 'other.jpg'), await scene(88));
  const r = await findDuplicates({ roots: [dir], mode: 'similar' });
  const sets = r.groups.map((g) => g.members.map((m) => m.name).sort());
  assert.deepEqual(sets, [['IMG_0001.HEIC', 'IMG_0001.jpg']]);
  assert.equal(r.errors.length, 0);
});
