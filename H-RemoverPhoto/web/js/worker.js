// All the heavy work happens here, off the page, so the page never freezes.
import * as ort from '../ort/ort.wasm.min.mjs';
import { getFiles, tidy } from './store.js';
import { openWeights } from './weights.js';
import * as img from './imaging.js';

const base = new URL('../', import.meta.url).href;
const SIZE = 512; // the eraser's picture size
const TILE = 192;
let catalogue;
let engine;
let live = { name: null, session: null };
let threads = 1;
let stopId = 0;

async function list() {
  if (!catalogue) {
    const r = await fetch(new URL('models/models.json', base));
    if (!r.ok) throw new Error('download');
    catalogue = await r.json();
  }
  return catalogue;
}

/** Start the engine once: unpack it, then set how many cores it may use. */
async function startEngine(bytes) {
  const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
  ort.env.wasm.wasmBinary = await new Response(stream).arrayBuffer();
  ort.env.wasm.wasmPaths = { mjs: new URL('ort/ort-wasm-simd-threaded.mjs', base).href };
  const cores = navigator.hardwareConcurrency || 2;
  // One core stays free for the page: on Windows, with all of them taken, a
  // click could wait 10 to 30 seconds.
  threads = self.crossOriginIsolated && self.name !== 'one core' ? Math.max(1, Math.min(4, cores - 1)) : 1;
  ort.env.wasm.numThreads = threads;
  ort.env.logLevel = 'error';
}

async function load(name, tell) {
  if (live.name === name) return live.session;
  // One model in memory at a time: phones have little to spare.
  if (live.session) { await live.session.release(); live = { name: null, session: null }; }
  const all = await list();
  const m = all.models[name];
  const files = engine ? m.files : [...all.engine, ...m.files];
  const got = await getFiles(base, files, (p) => tell({ stage: 'download', ...p }));
  tell({ stage: 'open' });
  let o = 0;
  if (!engine) {
    const n = all.engine.reduce((s, f) => s + f.size, 0);
    await startEngine(new Uint8Array(got, 0, n));
    engine = true;
    o = n;
    tidy(base, [...all.engine, ...Object.values(all.models).flatMap((x) => x.files)]).catch(() => {});
  }
  const graph = new Uint8Array(got.slice(o + m.graph[0], o + m.graph[1]));
  const pack = got.slice(o + m.pack[0], o + m.pack[1]);
  drop(got);
  const weights = openWeights(pack, m.index);
  drop(pack);
  const session = await ort.InferenceSession.create(graph, {
    executionProviders: ['wasm'],
    externalData: [{ path: 'w.bin', data: new Uint8Array(weights.buffer) }],
    enableCpuMemArena: false,
    graphOptimizationLevel: 'all',
  });
  drop(weights.buffer);
  live = { name, session };
  return session;
}

// Give big buffers back at once instead of when the browser gets to it.
const drop = (buffer) => { try { buffer.transfer?.(0); } catch { /* older browsers clean up later */ } };

const run = (session, input, output, shape) => async (data) => {
  const t = new ort.Tensor('float32', data, shape);
  const r = await session.run({ [input]: t });
  const out = r[output].data;
  r[output].dispose?.();
  return out;
};

const jobs = {
  async cut({ rgba, w, h, light }, tell) {
    const name = light ? 'cutLight' : 'cut';
    const s = await load(name, tell);
    const size = catalogue.models[name].size;
    tell({ stage: 'work', part: 0 });
    const px = new Uint8ClampedArray(rgba);
    const { alpha, found } = await img.cutOut(px, w, h, size, run(s, 'input_image', 'output_image', [1, 3, size, size]),
      (part) => tell({ stage: 'work', part }));
    return { alpha: alpha.buffer, found };
  },
  // rgba and mask are the region around the hole only.
  async erase({ rgba, mask, w, h }, tell) {
    const s = await load('erase', tell);
    tell({ stage: 'work', part: 0 });
    const px = new Uint8ClampedArray(rgba);
    const m = img.widen(new Uint8ClampedArray(mask), w, h, Math.max(2, Math.round(Math.max(w, h) / 160)));
    const answer = await run(s, 'input', 'output', [1, 4, SIZE, SIZE])(img.eraseTensor(px, m, w, h, SIZE));
    img.eraseApply(px, m, w, h, answer, SIZE);
    return { rgba: px.buffer };
  },
  async enhance({ id, rgba, w, h, outW, outH }, tell) {
    const s = await load('enhance', tell);
    tell({ stage: 'work', part: 0 });
    const out = await img.enhance(new Uint8ClampedArray(rgba), w, h, outW, outH, TILE,
      run(s, 'input', 'output', [1, 3, TILE, TILE]), (part) => tell({ stage: 'work', part }), () => stopId === id);
    return out ? { rgba: out.buffer } : { stopped: true };
  },
};

let line = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.op === 'stop') { stopId = data.id; return; }
  line = line.then(async () => {
    const { id, op } = data;
    const tell = (p) => self.postMessage({ id, progress: p });
    try {
      const result = await jobs[op](data, tell);
      self.postMessage({ id, result }, Object.values(result).filter((v) => v instanceof ArrayBuffer));
    } catch (e) {
      const text = String(e?.message || e);
      const why = text === 'download' ? 'download' : /memory|allocation|bad_alloc|RangeError|out of bounds/i.test(text) ? 'memory' : 'other';
      if (why !== 'download') live = { name: null, session: null };
      self.postMessage({ id, error: why, text });
    }
  });
};
