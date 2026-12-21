'use strict';
// Runs the app's own speech path (src/core/whisper.js transcribeLong: long
// audio cut at quiet moments into pieces of up to 28 s) with the arguments
// asr.py passes to whisper-cli, and writes the words as whisper-cli JSON so
// asr.py scores it the same way. H_CLIP_WHISPER must point at whisper-cli.
// usage: node app_cli.js -m MODEL -f WAV -l LANG -of OUT [--greedy]
const fs = require('node:fs');
const { transcribeLong } = require('../src/core/whisper');

const args = process.argv.slice(2);
const val = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
(async () => {
  const t = Date.now();
  const r = await transcribeLong(val('-f'), {
    model: val('-m'),
    language: val('-l') || 'auto',
    greedy: args.includes('--greedy'),
  });
  fs.writeFileSync(`${val('-of')}.json`, JSON.stringify({ transcription: r.words.map((w) => (w.p === undefined ? { text: w.w } : { text: w.w, p: w.p })) }));
  process.stderr.write(`app path: ${r.words.length} words in ${((Date.now() - t) / 1000).toFixed(1)} s\n`);
})().catch((e) => {
  process.stderr.write(String(e && e.stack ? e.stack : e));
  process.exit(1);
});
