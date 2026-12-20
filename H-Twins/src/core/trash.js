'use strict';

// Moves photos the user marked to the system Trash / Recycle Bin.
// It never deletes a file for good. Before moving anything it checks again
// that each file is one this scan found, inside a folder the user picked, not
// a link, and unchanged since the scan, and that every group keeps at least
// one photo. If moving to the Trash fails, the file is left where it is.

const fs = require('node:fs');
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

// trashItem: async (path) => void, e.g. Electron's shell.trashItem.
async function moveToTrash(ids, ctx, trashItem) {
  const list = checkRequest(ids, ctx);
  const moved = [];
  const failed = [];
  for (const id of list) {
    const f = ctx.byId.get(id);
    const why = checkFile(f, ctx.roots);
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

module.exports = { moveToTrash, checkRequest, checkFile };
