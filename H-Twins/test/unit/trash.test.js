'use strict';
// Runs with Node alone (no sharp, no Electron): trash.js only needs node built-ins.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { moveToTrash, volumeHasTrash } = require('../../src/core/trash');

function setup(names) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-trash-')));
  const files = names.map((name, i) => {
    const p = path.join(root, name);
    fs.writeFileSync(p, `photo bytes ${name}`);
    const st = fs.statSync(p);
    return { id: i + 1, path: p, name, size: st.size, mtimeMs: Math.round(st.mtimeMs) };
  });
  const byId = new Map(files.map((f) => [f.id, f]));
  const groups = [{ id: 1, members: files }];
  const trashed = [];
  const trashItem = async (p) => {
    trashed.push(p);
    fs.rmSync(p);
  };
  return { root, files, ctx: { roots: [root], byId, groups }, trashed, trashItem };
}

test('the kept photo was deleted outside the app after the scan: its copy is not moved', async () => {
  const { files, ctx, trashed, trashItem } = setup(['keep.jpg', 'copy.jpg']);
  const [keep, copy] = files;
  fs.rmSync(keep.path);
  const res = await moveToTrash([copy.id], ctx, trashItem, { canTrash: async () => true });
  assert.deepEqual(res.moved, []);
  assert.deepEqual(res.failed.map((f) => [f.id, f.reason]), [[copy.id, 'no-keeper']]);
  assert.deepEqual(trashed, []);
  assert.ok(fs.existsSync(copy.path), 'the last real copy stays');
});

test('the kept photo was moved away or changed after the scan: its copies are not moved', async () => {
  const a = setup(['keep.jpg', 'copy.jpg']);
  fs.renameSync(a.files[0].path, path.join(os.tmpdir(), `moved-away-${process.pid}.jpg`));
  const ra = await moveToTrash([a.files[1].id], a.ctx, a.trashItem, { canTrash: async () => true });
  assert.deepEqual(ra.failed.map((f) => f.reason), ['no-keeper']);
  assert.ok(fs.existsSync(a.files[1].path));

  const b = setup(['keep.jpg', 'copy.jpg']);
  fs.appendFileSync(b.files[0].path, 'edited');
  const rb = await moveToTrash([b.files[1].id], b.ctx, b.trashItem, { canTrash: async () => true });
  assert.deepEqual(rb.failed.map((f) => f.reason), ['no-keeper']);
  assert.ok(fs.existsSync(b.files[1].path));
  assert.deepEqual([...a.trashed, ...b.trashed], []);
});

test('a group that still has one real kept photo moves as before', async () => {
  const { files, ctx, trashed, trashItem } = setup(['keep1.jpg', 'keep2.jpg', 'copy.jpg']);
  fs.rmSync(files[0].path); // one kept photo is gone, the other is still there
  const res = await moveToTrash([files[2].id], ctx, trashItem, { canTrash: async () => true });
  assert.deepEqual(res.moved.map((m) => m.id), [files[2].id]);
  assert.deepEqual(res.failed, []);
  assert.deepEqual(trashed, [files[2].path]);
});

test('a file on a drive with no Trash is never handed to the Trash and stays where it is', async () => {
  const { files, ctx, trashed, trashItem } = setup(['keep.jpg', 'copy.jpg']);
  const res = await moveToTrash([files[1].id], ctx, trashItem, { canTrash: async () => false });
  assert.deepEqual(res.moved, []);
  assert.deepEqual(res.failed.map((f) => [f.id, f.reason]), [[files[1].id, 'no-trash']]);
  assert.deepEqual(trashed, []);
  assert.ok(fs.existsSync(files[1].path));
});

test('on Windows only drives with a Recycle Bin count as having a Trash', async () => {
  const has = new Set(['C:\\$RECYCLE.BIN']);
  const exists = (p) => has.has(p);
  const types = { 'C:\\': 'Fixed', 'D:\\': 'Fixed', 'E:\\': 'Removable', 'Z:\\': 'Network' };
  const driveType = async (root) => types[root];
  const devOf = () => 1n; // every file sits on its drive letter's own volume
  const win = { platform: 'win32', exists, driveType, devOf };
  assert.equal(await volumeHasTrash('C:\\Users\\me\\Pictures\\a.jpg', win), true);
  assert.equal(await volumeHasTrash('D:\\Photos\\a.jpg', win), true); // a fixed drive gets its Recycle Bin on first use
  assert.equal(await volumeHasTrash('E:\\DCIM\\a.jpg', win), false); // USB stick or SD card
  assert.equal(await volumeHasTrash('Z:\\Shared\\a.jpg', win), false); // mapped network drive
  assert.equal(await volumeHasTrash('\\\\nas\\photos\\a.jpg', win), false); // network share
  assert.equal(await volumeHasTrash('D:\\Photos\\a.jpg', { platform: 'win32', exists }), false); // drive type unknown: stay safe
  assert.equal(await volumeHasTrash('D:\\Photos\\a.jpg', { platform: 'win32', exists, driveType: async () => { throw new Error('no'); } }), false);
  // macOS and Linux refuse by themselves when a volume has no Trash, so the move is tried there.
  assert.equal(await volumeHasTrash('/Volumes/USB/a.jpg', { platform: 'darwin', exists }), true);
  assert.equal(await volumeHasTrash('/media/usb/a.jpg', { platform: 'linux', exists }), true);
});

test('the kept photo disappears while the batch is being moved: the rest of its group stays', async () => {
  // Another app (a sync or backup tool) can remove the kept photo after the
  // first copies went. The check must be made again right before each move.
  const { files, ctx, trashed } = setup(['keep.jpg', 'copy1.jpg', 'copy2.jpg']);
  const [keep, c1, c2] = files;
  const trashItem = async (p) => {
    trashed.push(p);
    fs.rmSync(p);
    if (fs.existsSync(keep.path)) fs.rmSync(keep.path);
  };
  const res = await moveToTrash([c1.id, c2.id], ctx, trashItem, { canTrash: async () => true });
  assert.deepEqual(res.moved.map((m) => m.id), [c1.id]);
  assert.deepEqual(res.failed.map((f) => [f.id, f.reason]), [[c2.id, 'no-keeper']]);
  assert.ok(fs.existsSync(c2.path), 'the last real copy stays');
});

test('the kept photo is the very same file as the marked one (another path to it): nothing moves', async () => {
  // A hard link here stands for the same file seen twice, e.g. a folder that is
  // mounted twice (Linux bind mount, a share mounted at two places). Moving
  // one path to the Trash would take the kept photo with it.
  const { root, files, ctx, trashed, trashItem } = setup(['keep.jpg']);
  const keep = files[0];
  const twinPath = path.join(root, 'same.jpg');
  fs.linkSync(keep.path, twinPath);
  const twin = { id: 2, path: twinPath, name: 'same.jpg', size: keep.size, mtimeMs: keep.mtimeMs };
  ctx.byId.set(twin.id, twin);
  ctx.groups[0].members.push(twin);
  const res = await moveToTrash([twin.id], ctx, trashItem, { canTrash: async () => true });
  assert.deepEqual(res.moved, []);
  assert.deepEqual(res.failed.map((f) => [f.id, f.reason]), [[twin.id, 'same-file']]);
  assert.deepEqual(trashed, []);
  assert.ok(fs.existsSync(twinPath) && fs.existsSync(keep.path));
});

test('on Windows a stray $RECYCLE.BIN folder does not make a memory card or mounted folder safe', async () => {
  // Windows decides by the kind of drive, not by the folder. A USB stick or SD
  // card can carry a $RECYCLE.BIN folder copied from elsewhere and Windows
  // still deletes its files for good.
  const sameDev = () => 1n;
  const exists = () => true;
  const types = { 'C:\\': 'Fixed', 'E:\\': 'Removable' };
  const driveType = async (root) => types[root];
  assert.equal(await volumeHasTrash('E:\\DCIM\\a.jpg', { platform: 'win32', exists, driveType, devOf: sameDev }), false);
  // PowerShell blocked or too slow: the $RECYCLE.BIN folder is all we know, as before.
  assert.equal(await volumeHasTrash('C:\\Pictures\\a.jpg', { platform: 'win32', exists, driveType: async () => 'Unknown', devOf: sameDev }), true);
  // An SD card mounted into an empty folder on C: (no drive letter of its own):
  // the file is not on C:'s volume, so C:'s Recycle Bin says nothing about it.
  const devOf = (p) => (p.toLowerCase().startsWith('c:\\mnt\\sd') ? 7n : 1n);
  assert.equal(await volumeHasTrash('C:\\mnt\\sd\\DCIM\\a.jpg', { platform: 'win32', exists, driveType, devOf }), false);
  assert.equal(await volumeHasTrash('C:\\Pictures\\a.jpg', { platform: 'win32', exists, driveType, devOf }), true);
  assert.equal(await volumeHasTrash('C:\\Pictures\\a.jpg', { platform: 'win32', exists, driveType, devOf: () => { throw new Error('gone'); } }), false);
});

test('a photo that is in no group (it has no copy) is refused before anything moves', async () => {
  const { root, ctx, trashed, trashItem } = setup(['keep.jpg', 'copy.jpg']);
  const loneP = path.join(root, 'only-one.jpg');
  fs.writeFileSync(loneP, 'the only copy');
  const st = fs.statSync(loneP);
  ctx.byId.set(9, { id: 9, path: loneP, name: 'only-one.jpg', size: st.size, mtimeMs: Math.round(st.mtimeMs) });
  await assert.rejects(moveToTrash([9], ctx, trashItem, { canTrash: async () => true }), /Unknown photo/);
  assert.deepEqual(trashed, []);
  assert.ok(fs.existsSync(loneP));
});
