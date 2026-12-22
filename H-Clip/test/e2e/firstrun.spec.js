'use strict';
// First run on a weak computer, against the INSTALLED app (H_CLIP_EXECUTABLE),
// with the real speech engine, the real model download and real speech.
// Runs only when H_FIRSTRUN=1 (the "H! first run" workflow sets it). No test
// profile, no stand-in engine, no model put there before: exactly what a new
// user gets. H_CLIP_SPEECH is a sound file with real Arabic speech.
// The workflow can cut the network in the middle of the download with
// H_NET_CUT / H_NET_RESTORE (shell commands). See docs/RELEASE-CHECKLIST.md.
const { test, expect, _electron: electron } = require('@playwright/test');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ffmpegPath } = require('../../src/core/ffmpeg');
const watch = require('../../../release-gate/firstrun/watch');

test.skip(process.env.H_FIRSTRUN !== '1', 'first-run checks run in the H! first run workflow');

const EXE = process.env.H_CLIP_EXECUTABLE;
const REPORT = process.env.H_FIRSTRUN_REPORT || path.join(__dirname, '..', '..', 'e2e-results', 'firstrun.json');
const work = path.join(os.tmpdir(), 'فحص أول تشغيل');
const video = path.join(work, 'لقاء بالعراقي.mp4');
const JOB_MIN = Number(process.env.H_FIRSTRUN_JOB_MIN || 75);
const CUT_S = Number(process.env.H_NET_CUT_S || 30);
// A message a person can act on, not a code error.
const CODE_ERROR = /ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket|hang up|aborted|Error:|status code|\bat .*\.js|undefined/i;

test.beforeAll(() => {
  test.setTimeout(10 * 60000);
  fs.mkdirSync(work, { recursive: true });
  const speech = process.env.H_CLIP_SPEECH;
  if (!speech || !fs.existsSync(speech)) throw new Error('H_CLIP_SPEECH must point at a sound file with real speech');
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30', '-i', speech,
    '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  if (r.status !== 0) throw new Error(r.stderr.toString());
});

async function launch() {
  const args = [...watch.lowEndArgs()];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const env = { ...process.env };
  for (const k of ['H_CLIP_USER_DATA', 'H_CLIP_MODELS', 'H_CLIP_WHISPER', 'H_CLIP_LLAMA', 'H_CLIP_ENGINES', 'H_CLIP_FFMPEG', 'H_CLIP_FFPROBE']) delete env[k];
  const t0 = Date.now();
  const app = await electron.launch({ args, executablePath: EXE, env, timeout: 120000 });
  const page = await app.firstWindow({ timeout: 60000 });
  const tWindow = Date.now() - t0;
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const tReady = Date.now() - t0;
  const w = await watch.start(app, page, { name: 'H! Clip' });
  const toasts = [];
  await page.exposeFunction('__hToast', (t) => toasts.push(t)).catch(() => {});
  await page.evaluate(() => {
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__hToast(`${n.classList.contains('err') ? 'ERR ' : ''}${n.textContent}`); })
      .observe(document.body, { childList: true });
  });
  return { app, page, w, tWindow, tReady, toasts };
}

async function openVideo(app, page, file = video) {
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, file);
  await page.click('#drop');
  await expect(page.locator('#go')).toBeVisible({ timeout: 60000 });
  await page.locator('input[name=language][value=ar]').check({ force: true });
}

// What the working screen shows: overall percent and the current step's value.
async function readWork(page) {
  return page.evaluate(() => {
    const orb = document.querySelector('.orb');
    const now = document.querySelector('.stages li.now');
    return {
      on: !!orb,
      pct: orb ? Number(orb.getAttribute('aria-valuenow')) : null,
      stage: now ? now.textContent.trim() : '',
    };
  });
}

test('first start: fresh profile, window not blank, starts fast', async () => {
  test.setTimeout(5 * 60000);
  const { app, w, tWindow, tReady } = await launch();
  console.log(`window after ${tWindow} ms, ready after ${tReady} ms`);
  expect(tReady, 'the app was ready within 20 seconds').toBeLessThan(20000);
  await w.expectNotBlank('first start');
  const ud = await app.evaluate(({ app: a }) => a.getPath('userData'));
  console.log('profile folder:', ud);
  if (process.env.H_EXPECT_PROFILE) expect(ud).toContain(process.env.H_EXPECT_PROFILE);
  const report = await w.finish();
  report.case = 'first start'; report.windowMs = tWindow; report.readyMs = tReady;
  console.log("machine:", JSON.stringify(report.machine));
  await app.close();
  watch.check(report, REPORT);
});

test('first real job: model download on a weak line, cut in the middle, then real speech to clips', async () => {
  test.setTimeout(JOB_MIN * 60000);
  const { app, page, w, toasts } = await launch();
  await openVideo(app, page);
  await page.click('#go');
  const deadline = Date.now() + (JOB_MIN - 3) * 60000;
  // The ring counts each step on its own (the download in bytes, then the analysis):
  // inside one step, and one file, it must only go forward.
  const best = {};
  let top = 0;
  let last = '';
  let lastChange = Date.now();
  let cut = null; // time the network was cut
  let restored = false;
  let tries = 1;
  const seen = [];
  try {
    for (;;) {
      if (await page.locator('.clip').first().isVisible().catch(() => false)) break;
      const s = await readWork(page);
      const key = `${s.pct}|${s.stage}`;
      if (key !== last) { last = key; lastChange = Date.now(); seen.push({ t: Date.now(), ...s }); }
      if (s.on && s.pct !== null) {
        const mbTotal = (s.stage.match(/\/\s*(\d+)\s*MB/) || [])[1] || '';
        const step = `${s.stage.replace(/[\d.,%/]+|MB|\u2066|\u2069/g, '').trim()}|${mbTotal}`;
        if (best[step] !== undefined && s.pct < best[step] && tries === 1) throw new Error(`the percent went back from ${best[step]}% to ${s.pct}% in the same step ("${s.stage}")`);
        if (best[step] === undefined || s.pct > best[step]) best[step] = s.pct;
        if (s.pct > top) { top = s.pct; w.noteProgress(s.pct); }
      }
      // Cut the line once the download is going.
      const mb = (s.stage.match(/(\d+)\s*\/\s*(\d+)\s*MB/) || []).map(Number);
      if (!cut && mb.length && mb[2] && mb[1] / mb[2] > 0.2 && watch.runHook('H_NET_CUT')) { cut = Date.now(); console.log(`network cut at ${mb[1]} of ${mb[2]} MB`); }
      if (cut && !restored && Date.now() - cut > CUT_S * 1000) { watch.runHook('H_NET_RESTORE'); restored = true; lastChange = Date.now(); console.log('network back'); }
      // Back on the setup screen with an error: a person would press the button again.
      if (!s.on && await page.locator('#go').isVisible().catch(() => false)) {
        const errs = toasts.filter((t) => t.startsWith('ERR'));
        if (tries >= 3) throw new Error(`gave up after ${tries} tries; messages: ${errs.join(' | ')}`);
        if (cut && !restored) { watch.runHook('H_NET_RESTORE'); restored = true; }
        tries += 1;
        console.log(`try ${tries}, after: ${errs.slice(-1)[0] || 'no message'}`);
        await page.click('#go');
        lastChange = Date.now();
      }
      if (Date.now() - lastChange > 3 * 60000) throw new Error(`the screen did not change for 3 minutes (at ${s.pct}%, "${s.stage}")`);
      if (Date.now() > deadline) throw new Error(`not finished in time (at ${s.pct}%, "${s.stage}")`);
      await page.waitForTimeout(1000);
    }
  } finally {
    if (cut && !restored) watch.runHook('H_NET_RESTORE');
    console.log('messages shown:', JSON.stringify(toasts));
    console.log('tries:', tries);
    fs.mkdirSync(path.dirname(REPORT), { recursive: true });
    fs.writeFileSync(REPORT.replace(/\.json$/, '-clip-steps.json'), JSON.stringify({ seen, toasts, tries }, null, 2));
  }
  await w.expectNotBlank('clips found');
  expect(await page.locator('.clip').count()).toBeGreaterThan(0);
  await expect(page.locator('#words')).toContainText(/[\u0600-\u06FF]{2,}/);
  for (const t of toasts) expect(t, 'no code error shown to the user').not.toMatch(CODE_ERROR);
  const report = await w.finish(); report.case = 'first real job'; report.tries = tries; report.messages = toasts;
  await app.close();
  watch.check(report, REPORT);
});

test('stop in the middle of listening', async () => {
  test.setTimeout(20 * 60000);
  const { app, page, w, toasts } = await launch();
  // Another video: the app does not listen again to one it has already heard.
  const second = path.join(work, 'لقاء ثاني.mp4');
  fs.copyFileSync(video, second);
  await openVideo(app, page, second);
  await page.click('#go');
  await expect.poll(async () => (await readWork(page)).pct, { timeout: 10 * 60000 }).toBeGreaterThan(2);
  const tStop = Date.now();
  await page.click('#cancel');
  await expect(page.locator('#go')).toBeVisible({ timeout: 30000 });
  console.log(`stopped after ${Date.now() - tStop} ms, messages: ${JSON.stringify(toasts)}`);
  await w.expectNotBlank('after stop');
  const report = await w.finish(); report.case = 'stop';
  await app.close();
  watch.check(report, REPORT);
});
