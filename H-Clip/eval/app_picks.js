'use strict';
// Runs the app's own clip finder (and, with a model file, its smart ranking
// through llama-server) on eval transcripts, and prints the picks in the same
// form as highlights.py so score.py and the log readers work on both.
//
// usage: node app_picks.js TRANSCRIPT.json [LLM_MODEL.gguf]
//   env H_CLIP_LLAMA=/path/to/llama-server
const fs = require('node:fs');
const path = require('node:path');
const { findHighlights, candidatePool, pickRated } = require('../src/core/highlights');
const { LENGTHS } = require('../src/core/pipeline');

// Eval transcripts are whisper segments; spread each segment's words over its time.
function wordsOf(file) {
  const js = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = [];
  for (const s of js.transcription || []) {
    const ws = s.text.trim().split(/\s+/).filter(Boolean);
    const a = s.offsets.from / 1000;
    const b = s.offsets.to / 1000;
    const step = (b - a) / Math.max(1, ws.length);
    ws.forEach((w, k) => out.push({ w, s: a + k * step, e: a + (k + 0.9) * step }));
  }
  return out;
}

function print(mode, file, picks, secs) {
  for (const p of picks) console.log(`  ${p.start.toFixed(1).padStart(8)}- ${p.end.toFixed(1).padStart(7)} (${(p.end - p.start).toFixed(1)}s) score=${p.score}  | ${(p.title || '').slice(0, 80)}`);
  console.log(`PICKS ${mode} ${mode} ${path.basename(file)} in ${Math.round(secs)}s usage={}`);
}

async function main() {
  const [file, model] = process.argv.slice(2);
  const words = wordsOf(file);
  const len = LENGTHS.medium;
  let t = Date.now();
  print('app', file, findHighlights(words, { ...len, count: 6 }), (Date.now() - t) / 1000);
  if (!model) return;
  const llm = require('../src/core/llm');
  t = Date.now();
  const srv = await llm.start(model, { ctx: 8192 });
  try {
    const pool = candidatePool(words, { ...len, limit: 40 });
    const rated = await llm.rescore(srv.port, pool, {});
    const lang = /[\u0600-\u06ff]/.test(words.map((w) => w.w).join(' ')) ? 'ar' : 'en';
    const picked = await llm.titles(srv.port, pickRated(rated, 6), lang, {});
    print('app-smart', file, picked, (Date.now() - t) / 1000);
    console.log(`  rated ${rated.filter((c) => c.llmScore).length} of ${pool.length} candidates`);
  } finally {
    srv.stop();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
