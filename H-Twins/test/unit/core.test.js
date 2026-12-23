'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isInside, skipDir, normalizeRoots, isImage, walk, isCloudOnly } = require('../../src/core/scan');
const { distance, dhashFromGrey } = require('../../src/core/hash');
const { exactGroups, similarGroups, pickKeeper } = require('../../src/core/group');
const { checkRequest } = require('../../src/core/trash');
const { mapLimit } = require('../../src/core/pool');

test('isInside only accepts the folder itself and what is under it', () => {
  const root = path.resolve('/photos/trip');
  assert.equal(isInside(root, root), true);
  assert.equal(isInside(root, path.join(root, 'a', 'b.jpg')), true);
  assert.equal(isInside(root, path.resolve('/photos/trip2/b.jpg')), false);
  assert.equal(isInside(root, path.resolve('/photos/b.jpg')), false);
  assert.equal(isInside(root, path.join(root, '..', 'x.jpg')), false);
  assert.equal(isInside(root, path.join(root, '..file.jpg')), true); // a name that starts with dots is still inside
});

test('skips hidden folders and libraries owned by other apps', () => {
  for (const n of ['.git', 'Photos Library.photoslibrary', 'Catalog Previews.lrdata', '$RECYCLE.BIN', 'node_modules', 'iPhoto Library.photolibrary', 'Preview.app']) {
    assert.equal(skipDir(n), true, n);
  }
  for (const n of ['Trip 2025', 'صور العيد', 'DCIM']) assert.equal(skipDir(n), false, n);
});

test('knows photo types', () => {
  for (const n of ['a.JPG', 'b.jpeg', 'c.png', 'd.webp', 'e.heic', 'f.HEIF', 'g.dng', 'h.tiff', 'i.avif', 'j.gif', 'k.bmp', 'l.cr2']) assert.equal(isImage(n), true, n);
  for (const n of ['a.txt', 'b.mp4', 'c.pdf', 'jpg', 'd.jpg.zip']) assert.equal(isImage(n), false, n);
});

test('normalizeRoots drops missing folders and folders inside others', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-u-'));
  const inner = path.join(tmp, 'inner');
  fs.mkdirSync(inner);
  fs.writeFileSync(path.join(tmp, 'file.jpg'), 'x');
  const r = normalizeRoots([inner, tmp, path.join(tmp, 'nope'), path.join(tmp, 'file.jpg'), '', null]);
  assert.deepEqual(r, [fs.realpathSync.native(tmp)]);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('walk never follows links or junctions out of the picked folder', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-u-'));
  const inside = path.join(tmp, 'picked');
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(path.join(inside, 'sub'), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(inside, 'a.jpg'), 'aaa');
  fs.writeFileSync(path.join(inside, 'sub', 'b.png'), 'bbb');
  fs.writeFileSync(path.join(inside, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(inside, 'empty.jpg'), '');
  fs.writeFileSync(path.join(outside, 'c.jpg'), 'ccc');
  // A folder link (a junction on Windows, which needs no admin rights).
  fs.symlinkSync(outside, path.join(inside, 'link-dir'), process.platform === 'win32' ? 'junction' : 'dir');
  if (process.platform !== 'win32') fs.symlinkSync(path.join(outside, 'c.jpg'), path.join(inside, 'link.jpg'));
  fs.mkdirSync(path.join(inside, 'Old.photoslibrary'));
  fs.writeFileSync(path.join(inside, 'Old.photoslibrary', 'd.jpg'), 'ddd');
  const { files } = await walk(normalizeRoots([inside]));
  assert.deepEqual(files.map((f) => path.relative(fs.realpathSync.native(inside), f.path)).sort(), ['a.jpg', path.join('sub', 'b.png')]);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('distance counts different bits', () => {
  assert.equal(distance('0000000000000000', '0000000000000000'), 0);
  assert.equal(distance('ffffffffffffffff', '0000000000000000'), 64);
  assert.equal(distance('8000000000000001', '0000000000000000'), 2);
});

test('dHash of a left-to-right ramp is all ones', () => {
  const px = new Uint8Array(72);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) px[y * 9 + x] = x * 20;
  assert.equal(dhashFromGrey(px), 'ffffffffffffffff');
});

test('exact groups need the same digest', () => {
  const g = exactGroups([{ id: 1, digest: 'a' }, { id: 2, digest: 'b' }, { id: 3, digest: 'a' }, { id: 4 }, { id: 5, digest: 'b' }, { id: 6, digest: 'c' }]);
  assert.deepEqual(g.map((x) => x.map((f) => f.id)), [[1, 3], [2, 5]]);
});

test('look-alike groups do not chain', () => {
  const mk = (id, ph) => ({ id, ph, dh: ph, width: 100, height: 100 });
  // A..B 8 bits apart, B..C 8 apart, A..C 16 apart: with "normal" (10) C stays out.
  const A = mk(1, '0000000000000000');
  const B = mk(2, '00000000000000ff');
  const C = mk(3, '000000000000ffff');
  const groups = similarGroups([A, B, C], 'normal');
  assert.deepEqual(groups.map((g) => g.map((f) => f.id).sort()), [[1, 2]]);
  assert.equal(similarGroups([A, B, C], 'strict').length, 0);
});

test('look-alikes must have about the same shape', () => {
  const a = { id: 1, ph: '0000000000000000', dh: '0000000000000000', width: 1600, height: 1200 };
  const b = { ...a, id: 2, width: 1200, height: 1600 };
  assert.equal(similarGroups([a, b], 'loose').length, 0);
});

test('pickKeeper rules', () => {
  const m = [
    { id: 1, width: 800, height: 600, size: 100, mtimeMs: 3000, path: '/a/1.jpg' },
    { id: 2, width: 1600, height: 1200, size: 400, mtimeMs: 2000, path: '/a/2.jpg' },
    { id: 3, width: 1600, height: 1200, size: 300, mtimeMs: 1000, path: '/a/3.jpg' },
  ];
  assert.equal(pickKeeper(m, 'best'), 2);
  assert.equal(pickKeeper(m, 'oldest'), 3);
  assert.equal(pickKeeper(m, 'newest'), 1);
  assert.throws(() => pickKeeper(m, 'random'));
});

test('a trash request must keep one photo in every group and only name known photos', () => {
  const byId = new Map([[1, {}], [2, {}], [3, {}], [4, {}]]);
  const groups = [{ id: 1, members: [{ id: 1 }, { id: 2 }] }, { id: 2, members: [{ id: 3 }, { id: 4 }] }];
  const ctx = { byId, groups, roots: [] };
  assert.deepEqual(checkRequest([2, 4], ctx).sort(), [2, 4]);
  assert.throws(() => checkRequest([1, 2], ctx), /keep at least one/);
  assert.throws(() => checkRequest([9], ctx), /Unknown/);
  assert.throws(() => checkRequest(['../x'], ctx), /Unknown/);
  assert.throws(() => checkRequest([], ctx), /Nothing/);
  groups[0].members[0].gone = true; // already moved earlier
  assert.throws(() => checkRequest([2], ctx), /keep at least one/);
});

test('mapLimit keeps to the limit', async () => {
  let running = 0;
  let peak = 0;
  await mapLimit([...Array(20).keys()], 3, async () => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
  });
  assert.equal(peak, 3);
});

test('fast grouping gives the same groups as a plain one, and is quick', () => {
  const { similar, LEVELS } = require('../../src/core/group');
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed;
  };
  const rh = () => Array.from({ length: 16 }, () => '0123456789abcdef'[rnd() % 16]).join('');
  const base = Array.from({ length: 1500 }, (_, i) => ({ id: i, ph: rh(), dh: rh(), width: 4000, height: 3000 }));
  const items = base.map((x, i) => (i % 7 ? x : { ...x, ph: base[0].ph.slice(0, 14) + (i % 3 ? '00' : 'ff'), dh: base[0].dh.slice(0, 15) + '0' }));
  for (const lv of ['strict', 'normal', 'loose']) {
    const fast = similarGroups(items, lv).map((g) => g.map((x) => x.id));
    const sorted = [...items].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const used = new Set();
    const plain = [];
    for (let i = 0; i < sorted.length; i++) {
      if (used.has(i)) continue;
      const g = [sorted[i]];
      for (let j = i + 1; j < sorted.length; j++) {
        if (!used.has(j) && similar(sorted[i], sorted[j], LEVELS[lv])) {
          used.add(j);
          g.push(sorted[j]);
        }
      }
      used.add(i);
      if (g.length > 1) plain.push(g.map((x) => x.id));
    }
    assert.deepEqual(fast, plain, lv);
  }
  const many = Array.from({ length: 20000 }, (_, i) => ({ id: i, ph: rh(), dh: rh(), width: 4000, height: 3000 }));
  const t0 = Date.now();
  similarGroups(many, 'loose');
  assert.ok(Date.now() - t0 < 15000, `20,000 photos took ${Date.now() - t0} ms`);
});

test('a photo kept only in iCloud (size but no blocks on a Mac) is left out, not downloaded', () => {
  assert.equal(isCloudOnly({ size: 2400000, blocks: 0 }, 'darwin'), true);
  assert.equal(isCloudOnly({ size: 2400000, blocks: 4688 }, 'darwin'), false);
  assert.equal(isCloudOnly({ size: 2400000, blocks: 0 }, 'win32'), false);
  assert.equal(isCloudOnly({ size: 0, blocks: 0 }, 'darwin'), false);
});
