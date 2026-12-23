'use strict';

// The whole job from a long video to ready-to-edit clips:
//   1. make sure the models are on this computer (download once)
//   2. listen to the whole video (fast model) and find the best moments
//   3. listen again to just those moments with the accurate model, so the
//      captions people will see are as right as possible
//   4. optionally, a local language model writes a title for each clip
// Every stage reports progress and can be cancelled.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const models = require('./models');
const { transcribeVideo, transcribeWav, extractAudio } = require('./whisper');
const { findHighlights, titleOf } = require('./highlights');
const { fitClip } = require('./edges');
const { inClip } = require('./transcript');

function sentenceOf(text) {
  const m = /^.*?[.!?؟…](\s|$)/.exec(text);
  return m ? m[0].trim() : text;
}

const LENGTHS = {
  short: { min: 15, target: 28, max: 40 },
  medium: { min: 25, target: 45, max: 70 },
  long: { min: 45, target: 75, max: 110 },
};

// language: 'auto' | 'ar' | 'en'. Older projects may say 'iq' (Iraqi), which
// is Arabic: a hint for Iraqi words made no difference on real Iraqi speech.
function whisperLang(language) {
  if (language === 'iq') return 'ar';
  return ['ar', 'en'].includes(language) ? language : 'auto';
}

// Which speech model listens to the whole video, and which one writes the
// captions of the chosen clips. Measured on GitHub's 4-core machines:
// - English: the base model (about 150 MB) gets 4.3% of words wrong on a
//   21-minute talk and takes 1 minute; good enough to find moments. The
//   accurate model then writes the captions for the clips only.
// - Arabic and auto: the small models get half the words wrong on Arabic
//   talk, so the accurate model (turbo) listens to everything.
function speechPlan(language) {
  if (whisperLang(language) === 'en') return { findModel: 'whisper-base', captionModel: 'whisper-turbo', greedyFind: true };
  // Arabic chosen by name: the Arabic dialect model for everything. Auto keeps
  // turbo, which tells the languages apart.
  if (whisperLang(language) === 'ar') return { findModel: 'whisper-ar', captionModel: 'whisper-ar', greedyFind: false };
  return { findModel: 'whisper-turbo', captionModel: 'whisper-turbo', greedyFind: false };
}

async function analyze(opts, { base, onUpdate, signal } = {}) {
  const { input, info } = opts;
  const language = opts.language || 'auto';
  const plan = speechPlan(language);
  const findModel = opts.findModel || plan.findModel;
  const captionModel = opts.captionModel || plan.captionModel;
  const greedyFind = findModel === plan.findModel ? plan.greedyFind : false;
  const count = Math.max(1, Math.min(20, Number(opts.count) || 6));
  const len = LENGTHS[opts.length] || LENGTHS.medium;
  const send = (stage, progress, extra) => onUpdate && onUpdate({ stage, progress, ...extra });
  const check = () => {
    if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });
  };

  // 1. models
  const need = [...new Set([findModel, captionModel, ...(opts.smart && opts.llmModel ? [opts.llmModel] : [])])];
  // Progress counts the bytes of every model still to fetch, so the bar moves
  // evenly across them and the screen shows one "x / y MB".
  const missing = need.filter((id) => !models.isReady(base, id));
  const allBytes = missing.reduce((n, id) => n + (models.spec(id).size || 0), 0);
  let doneBytes = 0;
  for (const id of missing) {
    send('download', allBytes ? doneBytes / allBytes : 0, { model: id, received: doneBytes, total: allBytes });
    await models.download(base, id, {
      signal,
      onProgress: (p) => {
        const received = doneBytes + p.received;
        send('download', allBytes ? received / allBytes : 0, { model: id, received, total: allBytes, speed: p.speed, retry: p.retry, retries: p.retries });
      },
    });
    doneBytes += models.spec(id).size || 0;
  }
  check();

  // 2. whole video, or reuse a transcript made earlier with the same settings
  let words = opts.words;
  let level = opts.words ? opts.level : undefined;
  let detected = opts.detectedLanguage || null;
  if (!words) {
    send('listen', 0);
    const r = await transcribeVideo(input, {
      model: models.modelPath(base, findModel),
      language: whisperLang(language),
      greedy: greedyFind,
      duration: info.duration,
      signal,
      onProgress: (p) => send('listen', p),
    });
    words = r.words;
    level = r.level;
    detected = r.language;
  }
  check();
  if (!words.length) return { words, level, language: detected, clips: [], empty: true };

  send('find', 0);
  let clips = findHighlights(words, { ...len, count });
  send('find', 1);

  check();

  // 3. accurate captions for the chosen moments
  const refine = captionModel !== findModel && !opts.skipRefine;
  if (refine) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-refine-'));
    try {
      for (let i = 0; i < clips.length; i++) {
        const c = clips[i];
        const from = Math.max(0, c.start - 1);
        const to = Math.min(info.duration, c.end + 1);
        const wav = path.join(dir, `${i}.wav`);
        await extractAudio(input, wav, { start: from, end: to, signal });
        const r = await transcribeWav(wav, {
          model: models.modelPath(base, captionModel),
          language: whisperLang(language) === 'auto' && detected ? detected : whisperLang(language),
          offset: from,
          signal,
          onProgress: (p) => send('refine', (i + p) / clips.length),
        });
        // Swap in the better words for this stretch of the video.
        words = words.filter((w) => w.e <= from || w.s >= to).concat(r.words).sort((a, b) => a.s - b.s);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  // Edges in the quiet next to the first and last word, then text and titles,
  // all from the final words.
  clips = clips.map((c0) => {
    const c = fitClip(c0, words, level, info.duration, { exact: !refine });
    const ws = words.filter((w) => inClip(w, c.start, c.end));
    const text = ws.map((w) => w.w).join(' ');
    return { ...c, text: text || c.text, title: text ? titleOf(sentenceOf(text)) : c.title };
  });

  // 4. optional smart titles: a small language model on this computer writes
  // a short title for each chosen clip, in the video's language. It does not
  // re-rank: on three hand-marked TED talks its ranking found 6 of the 15 best
  // moments against 7 for the editor score alone (eval part smartcheck).
  if (opts.smart && opts.llmModel && clips.length) {
    check();
    const llm = require('./llm');
    send('rank', 0);
    const srv = await llm.start(models.modelPath(base, opts.llmModel), { signal });
    try {
      const lang = whisperLang(language) === 'auto' ? detected : whisperLang(language);
      clips = (await llm.titles(srv.port, clips, lang, { signal })).map(({ llmTitle, ...c }) => c);
    } finally {
      srv.stop();
    }
    send('rank', 1);
  }
  send('done', 1);
  return { words, level, language: detected, clips };
}

module.exports = { analyze, LENGTHS, whisperLang, speechPlan };
