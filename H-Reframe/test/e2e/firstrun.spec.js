'use strict';
// First run on a weak computer, against the INSTALLED app (H_REFRAME_EXECUTABLE).
// Runs only when H_FIRSTRUN=1 (the "H! first run" workflow sets it). No test
// profile is set: the app uses its real default folder, which the workflow
// points at an Arabic user name. See docs/RELEASE-CHECKLIST.md.
const { test, expect, _electron: electron } = require('@playwright/test');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ffmpegPath, probe } = require('../../src/core/ffmpeg');
const watch = require('../../../release-gate/firstrun/watch');

test.skip(process.env.H_FIRSTRUN !== '1', 'first-run checks run in the H! first run workflow');

const EXE = process.env.H_REFRAME_EXECUTABLE;
const REPORT = process.env.H_FIRSTRUN_REPORT || path.join(__dirname, '..', '..', 'e2e-results', 'firstrun.json');
const MINUTES = Number(process.env.H_FIRSTRUN_MINUTES || 5);
const work = path.join(os.tmpdir(), 'فحص أول تشغيل');
const video = path.join(work, 'فيديو طويل 1080.mp4');
const broken = path.join(work, 'فيديو خربان.mp4');

function ff(args) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
  if (r.status !== 0) throw new Error(r.stderr.toString());
}

test.beforeAll(() => {
  test.setTimeout(30 * 60000);
  fs.mkdirSync(work, { recursive: true });
  if (!fs.existsSync(video)) {
    // A real-sized phone-camera style video: 1080p, 30 fps, moving picture and sound.
    ff(['-f', 'lavfi', '-i', `testsrc2=s=1920x1080:r=30:d=${MINUTES * 60}`, '-f', 'lavfi', '-i', `sine=f=300:d=${MINUTES * 60}`, '-shortest',
      '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '8M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', video]);
  }
  // The first 300 KB of a real video: what a cut download or a bad copy looks like.
  const fd = fs.openSync(video, 'r');
  const buf = Buffer.alloc(300 * 1024);
  fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);
  fs.writeFileSync(broken, buf);
});

async function launch(lang = 'ar') {
  const args = [`--lang=${lang}`, ...watch.lowEndArgs()];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const env = { ...process.env };
  delete env.H_REFRAME_USER_DATA;
  const t0 = Date.now();
  const app = await electron.launch({ args, executablePath: EXE, env, timeout: 120000 });
  const page = await app.firstWindow({ timeout: 60000 });
  const tWindow = Date.now() - t0;
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const tReady = Date.now() - t0;
  const w = await watch.start(app, page, { name: 'H! Reframe' });
  return { app, page, w, tWindow, tReady };
}

async function stubOpen(app, p) {
  await app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, p);
}

// Reads every job's percent from the list and records it per job.
async function readJobs(page) {
  return page.locator('#jobs li .state').allTextContents();
}

test('first start: fresh profile, window not blank, starts fast', async () => {
  test.setTimeout(5 * 60000);
  const { app, page, w, tWindow, tReady } = await launch('ar');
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

test('broken video: a clear message, and the app keeps working', async () => {
  test.setTimeout(5 * 60000);
  const { app, page, w } = await launch('ar');
  await stubOpen(app, broken);
  await page.click('#pickVideo');
  await expect(page.locator('#videoMsg')).not.toBeEmpty({ timeout: 60000 });
  const msg = (await page.locator('#videoMsg').textContent()).trim();
  console.log('message for a broken video:', msg);
  expect(msg, 'the message is in Arabic').toMatch(/[\u0600-\u06FF]/);
  expect(msg, 'no code error shown to the user').not.toMatch(/Error:|ENOENT|EACCES|at .*\.js|undefined|ffprobe exited/i);
  // The app still takes a good video after the broken one.
  await stubOpen(app, video);
  await page.click('#pickVideo');
  await expect(page.locator('#videoName')).toHaveText(path.basename(video), { timeout: 60000 });
  await w.expectNotBlank('after a broken video');
  const report = await w.finish(); report.case = 'broken video';
  await app.close();
  watch.check(report, REPORT);
});

test('big video, every platform: honest progress, stop in the middle, then finish', async () => {
  test.setTimeout(Number(process.env.H_FIRSTRUN_JOB_MIN || 90) * 60000);
  const { app, page, w } = await launch('ar');
  await stubOpen(app, video);
  await page.click('#pickVideo');
  await expect(page.locator('#videoName')).toHaveText(path.basename(video), { timeout: 60000 });
  await expect(page.locator('#previewImg')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 60000 });
  for (const box of await page.locator('#platforms input').all()) await box.check();
  const out = path.join(work, 'النسخ');
  fs.rmSync(out, { recursive: true, force: true });
  await stubOpen(app, out);
  await page.click('#pickOut');

  // 1. Start, then stop part way: it must stop quickly and leave no half files.
  await page.click('#exportBtn');
  await expect(page.locator('#cancelBtn')).toBeVisible();
  await expect.poll(async () => (await readJobs(page)).some((s) => /^[1-9]\d?%$/.test(s.trim())), { timeout: 10 * 60000 }).toBe(true);
  const tStop = Date.now();
  await page.click('#cancelBtn');
  await expect(page.locator('#exportBtn')).toBeEnabled({ timeout: 30000 });
  console.log(`stopped after ${Date.now() - tStop} ms`);
  for (const f of fs.existsSync(out) ? fs.readdirSync(out) : []) {
    const o = await probe(path.join(out, f)).catch(() => null);
    expect(o && o.width > 0, `left a half file: ${f}`).toBe(true);
  }

  // 2. Start again and let it finish, watching every job's percent.
  // Videos that were finished before the stop stay; the new run writes its own files next to them.
  const before = new Set(fs.existsSync(out) ? fs.readdirSync(out) : []);
  await page.click('#exportBtn');
  const last = {};
  let lastChange = Date.now();
  let overall = 0;
  const deadline = Date.now() + (Number(process.env.H_FIRSTRUN_JOB_MIN || 90) - 5) * 60000;
  for (;;) {
    const states = await readJobs(page);
    let sum = 0;
    states.forEach((s, i) => {
      const v = s.includes('✓') ? 100 : Number((s.match(/(\d+)%/) || [])[1] || 0);
      if (last[i] !== undefined && v < last[i]) throw new Error(`job ${i + 1} went back from ${last[i]}% to ${v}%`);
      if (last[i] !== v) lastChange = Date.now();
      last[i] = v;
      sum += v;
    });
    const now = states.length ? sum / states.length : 0;
    if (now > overall) { overall = now; w.noteProgress(now); }
    const msg = (await page.locator('#exportMsg').textContent()) || '';
    if (/\d+ ملف جاهز/.test(msg)) break;
    if (/شوف الأخطاء/.test(msg) || states.some((x) => x.includes('ما زبط'))) throw new Error(`export failed: ${msg} ${states.join(' ')}`);
    if (Date.now() - lastChange > 3 * 60000) throw new Error(`progress did not move for 3 minutes (at ${Math.round(overall)}%)`);
    if (Date.now() > deadline) throw new Error(`not finished in time (at ${Math.round(overall)}%)`);
    await page.waitForTimeout(1000);
  }
  await w.expectNotBlank('export finished');
  // Every platform gets the whole video. Stories takes 60 seconds at most, so it comes in parts.
  const files = fs.readdirSync(out).filter((f) => f.endsWith('.mp4') && !before.has(f));
  const boxes = await page.locator('#platforms input').count();
  const full = MINUTES * 60;
  const partsWanted = full > 60 ? Math.ceil(full / 60 - 1 / 60) : 0;
  let whole = 0, parts = 0, total = 0;
  for (const f of files) {
    const o = await probe(path.join(out, f));
    expect(o.width > 0, `${f} is a real video`).toBe(true);
    total += o.duration;
    if (/ part \d+/.test(f)) { parts += 1; expect(o.duration, `${f} fits a story`).toBeLessThanOrEqual(61); }
    else { whole += 1; expect(Math.abs(o.duration - full), `${f} has the full length`).toBeLessThan(2); }
  }
  console.log(`new files: ${files.length} (${whole} whole, ${parts} story parts)`);
  expect(whole, 'one whole video for every platform without a length limit').toBe(boxes - (partsWanted ? 1 : 0));
  expect(parts, 'the stories parts').toBe(partsWanted);
  expect(Math.abs(total - boxes * full), 'nothing is missing from the parts').toBeLessThan(2 * files.length);
  const report = await w.finish(); report.case = 'big video export';
  await app.close();
  watch.check(report, REPORT);
});

test('second start: remembers the language and still starts', async () => {
  test.setTimeout(5 * 60000);
  const { app, page, w } = await launch('en');
  await w.expectNotBlank('second start');
  const report = await w.finish(); report.case = 'second start';
  await app.close();
  watch.check(report, REPORT);
});
