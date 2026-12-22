'use strict';

// Moves photos the user marked to the system Trash / Recycle Bin.
// It never deletes a file for good. Before moving anything it checks again
// that each file is one this scan found, inside a folder the user picked, not
// a link, and unchanged since the scan, and that every group keeps at least
// one photo that is really still on disk, unchanged, right now. A file on a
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
// the file for good and reports success. So on Windows a file is handed over
// only when its drive has a Recycle Bin: a $RECYCLE.BIN folder, or a fixed
// (built-in or external hard) drive, which gets one the first time it is used.
// macOS and Linux refuse with an error when a volume has no Trash, and the
// file stays. driveType: async ('E:\\') => 'Fixed' | 'Removable' | 'Network' | ...
async function volumeHasTrash(p, { platform = process.platform, exists = fs.existsSync, driveType = null } = {}) {
  if (platform !== 'win32') return true;
  const root = path.win32.parse(path.win32.resolve(p)).root;
  if (!/^[A-Za-z]:\\$/.test(root)) return false; // \\server\share and other network paths
  if (exists(path.win32.join(root, '$RECYCLE.BIN'))) return true;
  if (!driveType) return false;
  try {
    return (await driveType(root)) === 'Fixed';
  } catch {
    return false;
  }
}

// trashItem: async (path) => void, e.g. Electron's shell.trashItem.
// opts.canTrash: async (path) => boolean, whether the file's drive has a Trash.
async function moveToTrash(ids, ctx, trashItem, { canTrash = volumeHasTrash } = {}) {
  const list = checkRequest(ids, ctx);
  const want = new Set(list);
  // The photo the person keeps may have been deleted, moved or edited by
  // another app after the scan. Then the marked copies may be the last ones,
  // so nothing in that group moves.
  const noKeeper = new Set();
  for (const g of ctx.groups) {
    const asked = g.members.filter((m) => want.has(m.id));
    if (!asked.length) continue;
    const keeperOk = g.members.some((m) => !want.has(m.id) && !m.gone && checkFile(ctx.byId.get(m.id) || m, ctx.roots) === null);
    if (!keeperOk) for (const m of asked) noKeeper.add(m.id);
  }
  const moved = [];
  const failed = [];
  for (const id of list) {
    const f = ctx.byId.get(id);
    if (noKeeper.has(id)) {
      failed.push({ id, path: f.path, reason: 'no-keeper' });
      continue;
    }
    const why = checkFile(f, ctx.roots) || ((await canTrash(f.path)) ? null : 'no-trash');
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
