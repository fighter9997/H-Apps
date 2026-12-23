'use strict';
// Clip edges: a clip never starts or ends inside a word (core/edges.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { fitClip, nudgeClip, measureLevel, upgradeProject, EDGES, FRAME } = require('../../src/core/edges');
const { wordsBetween } = require('../../src/core/transcript');

// A loudness track (base64, one dB value per 20 ms): loud over each word,
// quiet between them, as speech is.
function levelFor(ws, duration, { speech = 70, quiet = 20 } = {}) {
  const n = Math.ceil(duration / FRAME);
  const b = Buffer.alloc(n, quiet);
  for (const w of ws) for (let f = Math.floor(w.s / FRAME); f < Math.ceil(w.e / FRAME) && f < n; f++) b[f] = speech;
  return b.toString('base64');
}
const inside = (t, w) => w.s < t - 1e-6 && t < w.e - 1e-6;
const W = (w, s, e) => ({ w, s, e });

test('the reported case: clip found at 4.00, the accurate model times its first word 3.55 to 4.01', () => {
  const ws = [W('Last.', 2.9, 3.4), W('So', 3.55, 4.01), W('here', 4.05, 4.3), W('it', 4.35, 4.5), W('goes.', 4.55, 5.2), W('Next', 6, 6.4)];
  const level = levelFor(ws, 8);
  const c = fitClip({ start: 4.0, end: 5.2 }, ws, level, 8, { exact: false });
  assert.ok(c.start <= 3.55 && c.start >= 3.4, `start ${c.start}`);
  assert.ok(c.end >= 5.2 && c.end < 6, `end ${c.end}`);
  assert.deepEqual(wordsBetween(ws, c.start, c.end).map((w) => w.w), ['So', 'here', 'it', 'goes.']);
});

test('a start lands in the quiet before the first word, an end in the quiet after the last', () => {
  const ws = [W('one.', 0.2, 0.8), W('Two', 1.3, 1.7), W('three.', 1.8, 2.4), W('Four', 3.0, 3.5)];
  const c = fitClip({ start: 1.3, end: 2.4 }, ws, levelFor(ws, 4), 4);
  assert.ok(c.start > 0.8 && c.start < 1.3, `start ${c.start}`);
  assert.ok(c.end > 2.4 && c.end < 3.0, `end ${c.end}`);
});

test('the engine timed the first word late: the cut goes to where the sound is quiet', () => {
  // Spoken from 1.0, timed from 1.25; the sound shows the truth.
  const ws = [W('one.', 0.1, 0.5), W('Two', 1.25, 1.6), W('three.', 1.65, 2.1)];
  const lvWords = [W('one.', 0.1, 0.5), W('Two', 1.0, 1.6), W('three.', 1.65, 2.1)];
  const c = fitClip({ start: 1.25, end: 2.1 }, ws, levelFor(lvWords, 3), 3);
  assert.ok(c.start <= 1.0 && c.start >= 0.5, `start ${c.start}`);
});

test('a word of the sentence before that overlaps the start stays out', () => {
  const ws = [W('before.', 3.5, 4.05), W('So', 4.0, 4.3), W('this.', 4.35, 4.9)];
  for (const exact of [true, false]) {
    const c = fitClip({ start: 4.0, end: 4.9 }, ws, levelFor(ws, 6), 6, { exact });
    assert.deepEqual(wordsBetween(ws, c.start, c.end).map((w) => w.w), ['So', 'this.'], `exact ${exact}`);
  }
});

test('without loudness (older projects) edges get a small margin and stay out of words', () => {
  const ws = [W('a.', 0, 0.5), W('B', 1.0, 1.4), W('c.', 1.5, 2.0), W('D', 3, 3.3)];
  const c = fitClip({ start: 1.0, end: 2.0 }, ws, null, 4);
  assert.ok(Math.abs(c.start - 0.8) < 1e-9 && Math.abs(c.end - 2.2) < 1e-9, `${c.start} ${c.end}`);
});

test('the first and last seconds of the video are kept in bounds', () => {
  const ws = [W('Hi', 0.05, 0.4), W('there.', 0.45, 1.98)];
  const c = fitClip({ start: 0.05, end: 1.98 }, ws, levelFor(ws, 2), 2);
  assert.ok(c.start >= 0 && c.end <= 2, `${c.start} ${c.end}`);
});

test('trims move one sentence and keep every edge out of words', () => {
  const ws = [];
  let t = 0.3;
  for (let k = 0; k < 12; k++) {
    for (const w of ['alpha', 'beta', 'gamma', `end${k}.`]) {
      ws.push(W(w, t, t + 0.35));
      t += 0.4;
    }
    t += 0.4;
  }
  const level = levelFor(ws, t + 1);
  let c = fitClip({ start: ws[8].s, end: ws[23].e }, ws, level, t + 1);
  const check = (cl) => {
    for (const w of ws) assert.ok(!inside(cl.start, w) && !inside(cl.end, w), `${cl.start} ${cl.end} cut ${w.w}`);
  };
  check(c);
  const first = (cl) => wordsBetween(ws, cl.start, cl.end)[0].w;
  c = nudgeClip(c, ws, level, t + 1, 's-');
  assert.equal(first(c), 'alpha');
  assert.ok(c.start < ws[4].s, String(c.start));
  check(c);
  c = nudgeClip(c, ws, level, t + 1, 's+');
  assert.ok(Math.abs(c.start - fitClip({ start: ws[8].s, end: ws[23].e }, ws, level, t + 1).start) < 1e-9);
  c = nudgeClip(c, ws, level, t + 1, 'e+');
  assert.equal(wordsBetween(ws, c.start, c.end).pop().w, 'end6.');
  check(c);
  c = nudgeClip(c, ws, level, t + 1, 'e-');
  assert.equal(wordsBetween(ws, c.start, c.end).pop().w, 'end5.');
  check(c);
});

test('random speech: no fitted clip starts or ends inside a word, its words are whole', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let run = 0; run < 300; run++) {
    const ws = [];
    let t = rnd() * 0.5;
    for (let k = 0; k < 40; k++) {
      const len = 0.12 + rnd() * 0.5;
      const end = rnd() < 0.25 ? '.' : '';
      ws.push(W(`w${k}${end}`, +t.toFixed(2), +(t + len).toFixed(2)));
      t += len + rnd() * (rnd() < 0.3 ? 0.8 : 0.12);
    }
    const dur = t + 0.5;
    const level = levelFor(ws, dur, { speech: 60 + Math.floor(rnd() * 20), quiet: 10 + Math.floor(rnd() * 20) });
    const a = Math.floor(rnd() * 20);
    const b = a + 3 + Math.floor(rnd() * 15);
    for (const lv of [level, null]) {
      const c = fitClip({ start: ws[a].s, end: ws[b].e }, ws, lv, dur);
      // An edge may go up to 0.15 s into a word's timed start or end (the
      // engine's times are that loose) but never to its middle, and only
      // where the sound is quietest.
      const m = (w) => (w.s + w.e) / 2;
      assert.ok(c.start < m(ws[a]) && c.start <= ws[a].s + 0.15 + 1e-9, `run ${run}: first word cut at ${c.start}`);
      assert.ok(c.end > m(ws[b]) && c.end >= ws[b].e - 0.15 - 1e-9, `run ${run}: last word cut at ${c.end}`);
      if (a > 0) assert.ok(c.start >= m(ws[a - 1]), `run ${run}: word before in the clip`);
      if (ws[b + 1]) assert.ok(c.end <= m(ws[b + 1]), `run ${run}: word after in the clip`);
      const got = wordsBetween(ws, c.start, c.end);
      assert.equal(got.length, b - a + 1, `run ${run}`);
    }
  }
});

// Found on a real English reading (FLEURS): the engine timed "2." to end at
// 84.64 s, but the sound goes on until the pause at 85.3 s.
test('the engine timed a sentence\'s last word early: the end moves on to the real pause', () => {
  const dB = [67,67,64,64,64,60,58,50,44,45,43,44,47,47,45,44,55,65,69,71,72,72,72,72,72,69,61,44,35,35,47,52,50,65,64,54,39,28,46,53,57,57,57,56,64,68,68,65,65,63,64,63,62,63,62,61,60,62,63,65,65,67,68,70,71,71,70,68,68,67,66,65,64,61,63,62,60,56,59,66,62,61,61,58,47,37,41,50,54,57,58,61,62,63,58,57,59,64,66,66];
  const n = Math.ceil(90 / FRAME);
  const b = Buffer.alloc(n, 65);
  const f0 = Math.round(83.62 / FRAME);
  dB.forEach((v, k) => { b[f0 + k] = v; });
  for (let f = f0 + dB.length; f < Math.round(86.2 / FRAME); f++) b[f] = 5;
  const ws = [W('therefore', 82.64, 83.35), W('said', 83.35, 83.66), W('to', 83.66, 83.95), W('be', 83.95, 83.99),
    W('3', 83.96, 84.28), W('to', 84.28, 84.41), W('2.', 84.41, 84.64), W('Next', 86.2, 86.6)];
  const c = fitClip({ start: 82.64, end: 84.64 }, ws, b.toString('base64'), 90);
  const at = b[Math.round(c.end / FRAME)];
  assert.ok(c.end > 85.1 && c.end < 86.2, `end ${c.end}`);
  assert.ok(at <= 50, `end ${c.end} is in sound (${at} dB)`);
});

// Found on a real Arabic reading: its first word is timed from 0 s.
test('a clip that starts with the video\'s first word starts in the quiet before it', () => {
  const b = Buffer.alloc(Math.ceil(3 / FRAME), 70);
  for (let f = 0; f < Math.round(0.3 / FRAME); f++) b[f] = 3;
  const ws = [W('تشكلت', 0, 0.47), W('الأرض.', 0.5, 1.2), W('ثم', 2, 2.4)];
  const c = fitClip({ start: 0, end: 1.2 }, ws, b.toString('base64'), 3);
  assert.ok(c.start <= 0.15, `start ${c.start}`);
  assert.ok(b[Math.floor(c.start / FRAME)] <= 10, `start ${c.start} is in sound`);
});

test('loudness: speech is loud, silence quiet, one value per 20 ms', () => {
  const rate = 16000;
  const pcm = Buffer.alloc(rate * 2);
  for (let i = 0; i < rate / 2; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), i * 2);
  const lv = Buffer.from(measureLevel(pcm, rate), 'base64');
  assert.equal(lv.length, 50);
  assert.ok(lv[5] > 60 && lv[45] < 5, `${lv[5]} ${lv[45]}`);
});

test('a project from H! Clip 1.0.x gets its clip edges set once, on load', () => {
  const ws = [W('a.', 0, 0.5), W('B', 1.0, 1.4), W('c.', 1.5, 2.0)];
  const p = upgradeProject({ words: ws, duration: 3, clips: [{ id: 'c1', start: 1.0, end: 2.0 }] });
  assert.equal(p.edges, EDGES);
  assert.ok(p.clips[0].start < 1.0 && p.clips[0].end > 2.0);
  assert.equal(upgradeProject(p), p);
  assert.equal(upgradeProject(null), null);
});
