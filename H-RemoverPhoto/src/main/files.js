// Writing the finished photos. No Electron in here, so plain tests can run it.
import fs from 'node:fs/promises';
import path from 'node:path';

export const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const SAME = { png: ['.png'], jpeg: ['.jpg', '.jpeg'], webp: ['.webp'] };

/** A name every system accepts, from a photo's own name. */
export function safeName(name) {
  // eslint-disable-next-line no-control-regex
  const s = String(name).replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').replace(/[. ]+$/, '').slice(0, 120).trim();
  return !s || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? `photo-${s}`.replace(/-$/, '') : s;
}
/** The file has the ending of what is really in it. */
export const withExt = (file, format) => (SAME[format].includes(path.extname(file).toLowerCase()) ? file : `${file}.${EXT[format]}`);

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Write next to the final place first: a full disk or a pulled-out drive never
 *  leaves half a photo, or ruins the file that was there before. */
export async function writeWhole(file, bytes) {
  const part = path.join(path.dirname(file), `.${path.basename(file).slice(0, 80)}.${process.pid}.part`);
  try {
    await fs.writeFile(part, bytes);
    // On Windows an antivirus may hold the new file for a moment.
    for (let turn = 0; ; turn++) {
      try { await fs.rename(part, file); break; } catch (e) { if (turn === 5) throw e; await pause(120 * (turn + 1)); }
    }
  } catch (e) {
    await fs.rm(part, { force: true }).catch(() => {});
    throw e;
  }
}
/** A file in a folder that never replaces one that is already there. */
export async function writeNew(folder, name, format, bytes) {
  for (let n = 1; ; n++) {
    const file = path.join(folder, `${safeName(name)}${n > 1 ? ` (${n})` : ''}.${EXT[format]}`);
    if (await fs.access(file).then(() => true, () => false)) continue;
    await writeWhole(file, bytes);
    return file;
  }
}
