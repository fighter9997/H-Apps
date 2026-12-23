'use strict';

// Moves photos the user marked to the system Trash / Recycle Bin.
// It never deletes a file for good. Before moving anything it checks again
// that each file is one this scan found, inside a folder the user picked, not
// a link, and unchanged since the scan, and, right before each move, that its
// group keeps at least one photo that is really still on disk, unchanged, and
// not the same file reached by another path. A file on a
// drive with no Trash is never handed over. If moving to the Trash fails, the
// file is left where it is.

const fs = require('node:fs');
const path = require('node:path');
const { isInside } = require('./scan');

// ctx: { roots: [realpath], byId: Map(id -> file), groups: [{ id, members:[{id}] }] }
function checkRequest(ids, ctx) {
  if (!Array.isArray(ids) || !ids.length) throw new Error('Nothing marked');
  const want = new Set();
  for (const raw of ids) {
    const id = Number(raw);
    if (!Number.isInteger(id) || !ctx.byId.has(id)) throw new Error('Unknown photo');
    // A photo in no group has no copy at all: it is never a duplicate to remove.
    if (!ctx.groups.some((g) => g.members.some((m) => m.id === id))) throw new Error('Unknown photo');
    want.add(id);
  }
  // Every group must keep a photo that is still there.
  for (const g of ctx.groups) {
    const kept = g.members.filter((m) => !want.has(m.id) && !m.gone);
    if (g.members.some((m) => want.has(m.id)) && kept.length === 0) {
      throw Object.assign(new Error('Each group must keep at least one photo'), { code: 'KEEP_ONE' });
    }
  }
  return [...want];
}

function checkFile(f, roots) {
  let st;
  try {
    st = fs.lstatSync(f.path);
  } catch {
    return 'missing';
  }
  if (!st.isFile() || st.isSymbolicLink()) return 'not-a-file';
  if (st.size !== f.size || Math.round(st.mtimeMs) !== f.mtimeMs) return 'changed';
  let real;
  try {
    real = fs.realpathSync.native(f.path);
  } catch {
    return 'missing';
  }
  if (!roots.some((r) => isInside(r, real))) return 'outside';
  return null;
}

// On Windows, Electron's trashItem asks for the Recycle Bin silently. On a drive
// with no Recycle Bin (USB stick, SD card, network drive) Windows then deletes
// the file for good and reports success. Windows decides by the kind of drive,
// not by whether a $RECYCLE.BIN folder is there (a memory card can carry one
// copied from elsewhere). So on Windows a file is handed over only when:
// - it sits on its drive letter's own volume (not a disk mounted into a folder), and
// - that drive is a fixed (built-in or external hard) drive, or, only when the
//   kind of drive can't be learned, it already has a $RECYCLE.BIN folder.
// macOS and Linux refuse with an error when a volume has no Trash, and the
// file stays. driveType: async ('E:\\') => 'Fixed' | 'Removable' | 'Network' | ...
const NO_BIN_TYPES = new Set(['Removable', 'Network', 'CDRom', 'Ram', 'NoRootDirectory']);
const devOfPath = (p) => fs.statSync(p, { bigint: true }).dev;

async function volumeHasTrash(p, { platform = process.platform, exists = fs.existsSync, driveType = null, devOf = devOfPath } = {}) {
  if (platform !== 'win32') return true;
  const root = path.win32.parse(path.win32.resolve(p)).root;
  if (!/^[A-Za-z]:\\$/.test(root)) return false; // \\server\share and other network paths
  try {
    if (devOf(p) !== devOf(root)) return false;
  } catch {
    return false;
  }
  let type = null;
  if (driveType) {
    try {
      type = String(await driveType(root));
    } catch {
      type = null;
    }
  }
  if (type === 'Fixed') return true;
  if (NO_BIN_TYPES.has(type)) return false;
  return exists(path.win32.join(root, '$RECYCLE.BIN'));
}

// Which file on disk a path is (the same file can be reached by two paths: a
// folder mounted twice, a hard link). null when the system can't say.
function fileKey(p) {
  try {
    const st = fs.lstatSync(p, { bigint: true });
    return st.ino ? `${st.dev}:${st.ino}` : null;
  } catch {
    return null;
  }
}

// Whether `f` may go: its group must still keep a photo that is not being
// moved, is really still on disk and unchanged right now, and is not this very
// file reached by another path. Asked right before each move, because another
// app (sync, backup) can remove the kept photo while the batch is moving.
function keeperProblem(f, group, ctx, want) {
  if (!group) return 'no-keeper';
  const self = fileKey(f.path);
  let sameOnly = false;
  for (const m of group.members) {
    if (want.has(m.id) || m.gone) continue;
    const k = ctx.byId.get(m.id) || m;
    if (checkFile(k, ctx.roots) !== null) continue;
    const key = fileKey(k.path);
    if (self && key && self === key) {
      sameOnly = true;
      continue;
    }
    return null;
  }
  return sameOnly ? 'same-file' : 'no-keeper';
}

// trashItem: async (path) => void, e.g. Electron's shell.trashItem.
// opts.canTrash: async (path) => boolean, whether the file's drive has a Trash.
async function moveToTrash(ids, ctx, trashItem, { canTrash = volumeHasTrash } = {}) {
  const list = checkRequest(ids, ctx);
  const want = new Set(list);
  const groupOf = new Map();
  for (const g of ctx.groups) for (const m of g.members) groupOf.set(m.id, g);
  const moved = [];
  const failed = [];
  for (const id of list) {
    const f = ctx.byId.get(id);
    const why = checkFile(f, ctx.roots)
      || ((await canTrash(f.path)) ? null : 'no-trash')
      || keeperProblem(f, groupOf.get(id), ctx, want);
    if (why) {
      failed.push({ id, path: f.path, reason: why });
      continue;
    }
    try {
      await trashItem(f.path);
      if (fs.existsSync(f.path)) throw new Error('still there');
      f.gone = true;
      moved.push({ id, path: f.path, size: f.size });
    } catch {
      failed.push({ id, path: f.path, reason: 'trash-failed' });
    }
  }
  return { moved, failed };
}

module.exports = { moveToTrash, checkRequest, checkFile, volumeHasTrash };
