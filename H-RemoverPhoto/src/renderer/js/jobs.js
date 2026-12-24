// The AI's worker and the order its jobs run in.
import { notes } from './state.js';

let worker;
let ticket = 0;
const waiting = new Map();

function start() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: m }) => {
    const w = waiting.get(m.id);
    if (!w) return;
    if (m.progress) return w.progress(m.progress);
    waiting.delete(m.id);
    note();
    if (m.error) w.no(Object.assign(new Error(m.error), { detail: m.text }));
    else w.ok(m.result);
  };
  worker.onerror = (e) => {
    e.preventDefault();
    // The worker is gone (usually memory): the next job starts a fresh one.
    worker.terminate();
    worker = null;
    for (const w of waiting.values()) w.no(new Error('memory'));
    waiting.clear();
    note();
  };
}
/** Ask the worker for one job. The promise carries the job's id, for `stop`. */
export function ask(op, data, transfer, progress) {
  if (!worker) start();
  const id = ++ticket;
  const answer = new Promise((ok, no) => waiting.set(id, { ok, no, progress, op }));
  note();
  worker.postMessage({ id, op, ...data }, transfer);
  answer.id = id;
  return answer;
}
export const stop = (id) => worker?.postMessage({ op: 'stop', id });

// ---- one job at a time ---------------------------------------------------
const line = [];
let running = false;
/** `work` runs when its turn comes. What the person pressed a button for goes
 *  before the photos waiting in the strip. */
export function turn(pressed, work) {
  return new Promise((ok, no) => {
    const at = pressed ? line.findIndex((j) => !j.pressed) : -1, j = { pressed, work, ok, no };
    if (at < 0) line.push(j); else line.splice(at, 0, j);
    if (!running) run();
  });
}
async function run() {
  running = true;
  for (let j; (j = line.shift());) await j.work().then(j.ok, j.no);
  running = false;
}

// ---- when memory runs out ------------------------------------------------
// The window's page can be closed by the system without a word when memory runs
// out. A note left while the AI works shows that this happened; if it was
// cutting a photo out, the light version is used from then on.
const note = () => { const ops = [...waiting.values()].map((w) => w.op); notes.set('working', ops.includes('cut') ? 'cut' : ops[0]); };
export const died = notes.get('working');
notes.set('working', null);
if (died === 'cut') notes.set('light', '1');
let light = !!notes.get('light') || (navigator.deviceMemory || 8) < 4;
addEventListener('pagehide', () => notes.set('working', null));

/** Remove the background of a photo; with the light version if memory is short. */
export async function cut(p, begin) {
  for (;;) {
    const px = p.pixels(), was = light;
    try { return await begin({ rgba: px.data.buffer, w: p.w, h: p.h, light }, [px.data.buffer]); }
    catch (e) {
      if (e.message !== 'memory' || was) throw e;
      light = true;
      notes.set('light', '1');
    }
  }
}
