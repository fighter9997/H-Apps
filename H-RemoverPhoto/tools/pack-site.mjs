// Puts the engine and the packed models into web/, in checked 4 MB parts.
// Usage: node tools/pack-site.mjs <packs folder> <onnxruntime-web/dist folder>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const [packs, dist] = process.argv.slice(2);
const web = path.join(import.meta.dirname, '../web');
const PART = 4 * 1024 * 1024;
const NAMES = { cut: 'v1', erase: 'erase', enhance: 'sr' };

function parts(bytes, dir, stem) {
  fs.mkdirSync(path.join(web, dir), { recursive: true });
  const out = [];
  for (let o = 0, i = 0; o < bytes.length; o += PART, i++) {
    const b = bytes.subarray(o, o + PART);
    const p = `${dir}/${stem}.${String(i).padStart(2, '0')}`;
    fs.writeFileSync(path.join(web, p), b);
    out.push({ path: p, size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') });
  }
  return out;
}

fs.mkdirSync(path.join(web, 'ort'), { recursive: true });
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs']) {
  const js = fs.readFileSync(path.join(dist, f), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
  fs.writeFileSync(path.join(web, 'ort', f), js);
}
const wasm = zlib.gzipSync(fs.readFileSync(path.join(dist, 'ort-wasm-simd-threaded.wasm')), { level: 9 });
const all = { engine: parts(wasm, 'models/engine', 'wasm-gz'), models: {} };
const read = (folder, f) => fs.readFileSync(path.join(packs, folder, f));
for (const [name, folder] of Object.entries(NAMES)) {
  const graph = read(folder, 'graph.onnx'), pack = read(folder, 'weights.pack');
  const g = graph.length;
  all.models[name] = { graph: [0, g], pack: [g, g + pack.length], index: JSON.parse(read(folder, 'index.json')), files: parts(Buffer.concat([graph, pack]), `models/${name}`, 'part') };
}
// The light cut-out (384 instead of 512) for phones with little memory. It uses
// the same weights, so it only adds its own graph and window tables.
{
  const pieces = (folder) => {
    const pack = read(folder, 'weights.pack'), list = JSON.parse(read(folder, 'index.json'));
    const t = [...list.tensors].sort((a, b) => a.p - b.p);
    return { size: list.size, pack, list: t.map((e, i) => ({ e, bytes: pack.subarray(e.p, i + 1 < t.length ? t[i + 1].p : pack.length) })) };
  };
  const key = ({ e, bytes }) => `${e.t} ${e.s} ${crypto.createHash('sha1').update(bytes).digest('hex')}`;
  const full = pieces('v1'), light = pieces('v1s'), graph = read('v1s', 'graph.onnx');
  const known = new Map(full.list.map((x) => [key(x), x.e.p]));
  const extra = [];
  let at = full.pack.length;
  const tensors = light.list.map((x) => {
    const e = { ...x.e }, was = known.get(key(x));
    const p = was ?? at;
    if (was === undefined) { extra.push(x.bytes); at += x.bytes.length; }
    if ('m' in e) e.m += p - e.p;
    e.p = p;
    return e;
  });
  const start = all.models.cut.graph[1];
  all.models.cut.size = 512;
  all.models.cutLight = {
    size: 384, graph: [start + at, start + at + graph.length], pack: [start, start + at], index: { size: light.size, tensors },
    files: [...all.models.cut.files, ...parts(Buffer.concat([...extra, graph]), 'models/cut-light', 'part')],
  };
}
fs.writeFileSync(path.join(web, 'models/models.json'), JSON.stringify(all));
