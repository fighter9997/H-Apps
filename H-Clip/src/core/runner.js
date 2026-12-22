'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runFfmpeg } = require('./ffmpeg');
const { FONTS_DIR } = require('./clips');

// Each run gets its own working folder holding the subtitle files and a copy
// of the fonts, so ffmpeg sees short relative names on every system.
function makeWorkDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-'));
  if (files && Object.keys(files).length) {
    fs.mkdirSync(path.join(dir, 'fonts'));
    for (const f of fs.readdirSync(FONTS_DIR)) {
      if (f.endsWith('.ttf')) fs.copyFileSync(path.join(FONTS_DIR, f), path.join(dir, 'fonts', f));
    }
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text, 'utf8');
  }
  return dir;
}

async function runJob(job, { onProgress, signal } = {}) {
  if (job.kind === 'srt') {
    fs.writeFileSync(job.output, '\uFEFF' + job.text, 'utf8');
    return;
  }
  const dir = makeWorkDir(job.files);
  try {
    await runFfmpeg(job.args, {
      cwd: dir,
      signal,
      onProgress: (s) => onProgress && job.duration && onProgress(Math.min(1, s / job.duration)),
    });
  } catch (e) {
    try {
      fs.rmSync(job.output, { force: true });
    } catch {}
    throw e;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Runs every job in order. onUpdate({ index, total, job, progress, status, error })
async function runAll(jobs, { onUpdate, signal } = {}) {
  const results = [];
  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    if (signal && signal.aborted) break;
    onUpdate && onUpdate({ index: i, total: jobs.length, job, progress: 0, status: 'running' });
    try {
      await runJob(job, { signal, onProgress: (p) => onUpdate && onUpdate({ index: i, total: jobs.length, job, progress: p, status: 'running' }) });
      results.push({ output: job.output, ok: true });
      onUpdate && onUpdate({ index: i, total: jobs.length, job, progress: 1, status: 'done' });
    } catch (e) {
      results.push({ output: job.output, ok: false, error: e.message, cancelled: Boolean(e.cancelled) });
      onUpdate && onUpdate({ index: i, total: jobs.length, job, progress: 0, status: e.cancelled ? 'cancelled' : 'failed', error: e.message });
      if (e.cancelled) break;
    }
  }
  return results;
}

// How an export ended, for the screen. jobs and results line up one to one
// (runAll stops early on Cancel, so results can be shorter). A clip counts as
// made when its video was written; its cover and subtitle files do not count.
// state: 'cancelled' when Cancel was pressed, 'failed' when no clip was made,
// otherwise 'done'.
function exportOutcome(jobs, results, aborted) {
  const ids = [...new Set(jobs.map((j) => j.clipId))];
  const made = new Set();
  jobs.forEach((j, i) => {
    const r = results[i];
    if (!r || !r.ok) return;
    const hasVideo = jobs.some((x) => x.clipId === j.clipId && x.kind === 'video');
    if (j.kind === 'video' || !hasVideo) made.add(j.clipId);
  });
  const cancelled = Boolean(aborted) || results.some((r) => r && r.cancelled);
  const state = cancelled ? 'cancelled' : made.size ? 'done' : 'failed';
  return { state, made: made.size, total: ids.length };
}

module.exports = { runJob, runAll, makeWorkDir, exportOutcome };
