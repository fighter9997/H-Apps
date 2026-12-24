// Reads the AI's files, which come with the app: nothing is downloaded.
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/** files: [{path, size, sha256}]. Returns them joined, in order, as one
 *  ArrayBuffer. A damaged installation is told apart from every other fault. */
export async function readFiles(base, files) {
  const out = new Uint8Array(files.reduce((n, f) => n + f.size, 0));
  let o = 0;
  for (const f of files) {
    const at = o;
    o += f.size;
    const r = await fetch(new URL(f.path, base)).catch(() => null);
    const part = r?.ok ? await r.arrayBuffer() : new ArrayBuffer(0);
    if (part.byteLength !== f.size || hex(await crypto.subtle.digest('SHA-256', part)) !== f.sha256) throw new Error('files');
    out.set(new Uint8Array(part), at);
  }
  return out.buffer;
}
