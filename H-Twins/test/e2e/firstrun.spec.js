'use strict';
// First run on a weak computer, against the INSTALLED app (H_TWINS_EXECUTABLE).
// Runs only when H_FIRSTRUN=1 (the "H! first run" workflow sets it). No test
// profile is set: the app uses its real default folder. See docs/RELEASE-CHECKLIST.md.
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { sceneSvg } = require('../integration/helpers');
const watch = require('../../../release-gate/firstrun/watch');

test.skip(process.env.H_FIRSTRUN !== '1', 'first-run checks run in the H! first run workflow');

const EXE = process.env.H_TWINS_EXECUTABLE;
const REPORT = process.env.H_FIRSTRUN_REPORT || path.join(__dirname, '..', '..', 'e2e-results', 'firstrun.json');
const N = Number(process.env.H_FIRSTRUN_PHOTOS || 400);
const work = path.join(os.tmpdir(), 'فحص أول تشغيل');
const photos = path.join(work, 'صور الموبايل');
const COPIES = Math.round(N / 10);
const BROKEN = 4;

test.beforeAll(async () => {
  test.setTimeout(30 * 60000);
  if (fs.existsSync(path.join(photos, 'done.txt'))) return;
  fs.rmSync(photos, { recursive: true, force: true });
  fs.mkdirSync(path.join(photos, 'كاميرا'), { recursive: true });
  fs.mkdirSync(path.join(photos, 'واتساب'), { recursive: true });
  fs.mkdirSync(path.join(photos, 'نسخة احتياط'), { recursive: true });
  // 12 MP photos, the size of a phone camera, each one different.
  for (let i = 0; i < N; i++) {
    const buf = await sharp(sceneSvg(1000 + i * 7919, 4032, 3024)).jpeg({ quality: 92 }).toBuffer();
    fs.writeFileSync(path.join(photos, 'كاميرا', `صورة ${i + 1}.jpg`), buf);
    if (i < COPIES) {
      fs.writeFileSync(path.join(photos, 'نسخة احتياط', `صورة ${i + 1} (1).jpg`), buf);
      fs.writeFileSync(path.join(photos, 'واتساب', `IMG-${i + 1}-WA.jpg`), await sharp(buf).resize(1280).jpeg({ quality: 60 }).toBuffer());
    }
  }
  // Files a real phone folder has: a half-copied photo, an empty file, a text file named .jpg, a huge panorama.
  const one = fs.readFileSync(path.join(photos, 'كاميرا', 'صورة 1.jpg'));
  fs.writeFileSync(path.join(photos, 'كاميرا', 'نص صورة.jpg'), one.subarray(0, 20000));
  fs.writeFileSync(path.join(photos, 'كاميرا', 'فارغة.jpg'), Buffer.alloc(0));
  fs.writeFileSync(path.join(photos, 'كاميرا', 'مو صورة.jpg'), 'hello');
  fs.writeFileSync(path.join(photos, 'كاميرا', 'خربانة.png'), Buffer.from('89504e470d0a1a0a0000', 'hex'));
  await sharp(sceneSvg(77, 12000, 3000)).jpeg({ quality: 85 }).toFile(path.join(photos, 'كاميرا', 'بانوراما.jpg'));
  fs.writeFileSync(path.join(photos, 'done.txt'), 'ok');
});

async function launch(lang = 'ar') {
  const args = [`--lang=${lang}`, ...watch.lowEndArgs()];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const env = { ...process.env };
  delete env.H_TWINS_USER_DATA;
  const t0 = Date.now();
  const app = await electron.launch({ args, executablePath: EXE, env, timeout: 120000 });
  const page = await app.firstWindow({ timeout: 60000 });
  const tWindow = Date.now() - t0;
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const tReady = Date.now() - t0;
  const w = await watch.start(app, page, { name: 'H! Twins' });
  return { app, page, w, tWindow, tReady };
}

async function stubFolder(app, p) {
  await app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }); }, p);
}

const barPct = (page) => page.locator('#progBar').evaluate((e) => parseFloat(e.style.width) || 0);

test('first start: fresh profile, window not blank, starts fast', async () => {
  test.setTimeout(5 * 60000);
  const { app, w, tWindow, tReady } = await launch('ar');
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

test(`${N} phone photos with broken files: stop in the middle, then a full scan`, async () => {
  test.setTimeout(Number(process.env.H_FIRSTRUN_JOB_MIN || 60) * 60000);
  const { app, page, w } = await launch('ar');
  await stubFolder(app, photos);
  await page.click('#addFolder');
  await expect(page.locator('#folders li')).toHaveCount(1);

  // 1. Stop part way.
  await page.click('#scanBtn');
  await expect.poll(() => barPct(page), { timeout: 10 * 60000 }).toBeGreaterThan(5);
  const tStop = Date.now();
  await page.click('#cancelBtn');
  await expect(page.locator('#scanBtn')).toBeEnabled({ timeout: 30000 });
  console.log(`stopped after ${Date.now() - tStop} ms`);
  await w.expectNotBlank('after stop');

  // 2. Full scan, watching the bar.
  await page.click('#scanBtn');
  let best = 0;
  let lastChange = Date.now();
  let lastText = '';
  const deadline = Date.now() + (Number(process.env.H_FIRSTRUN_JOB_MIN || 60) - 5) * 60000;
  for (;;) {
    if (await page.locator('#scanBtn').isEnabled()) break;
    const v = await barPct(page);
    const txt = await page.locator('#progText').textContent();
    if (v < best - 0.5) throw new Error(`the bar went back from ${best}% to ${v}%`);
    if (v > best) { best = v; w.noteProgress(v); }
    if (txt !== lastText) { lastChange = Date.now(); lastText = txt; }
    if (Date.now() - lastChange > 3 * 60000) throw new Error(`progress did not move for 3 minutes ("${txt}", ${v}%)`);
    if (Date.now() > deadline) throw new Error(`not finished in time ("${txt}", ${v}%)`);
    await page.waitForTimeout(1000);
  }
  await expect(page.locator('#scanMsg')).toHaveText('');
  const sum = await page.locator('#sumText').textContent();
  const sub = await page.locator('#sumSub').textContent();
  console.log('result:', sum, '|', sub);
  // Every photo is looked at; the broken ones are counted and left alone, not a crash.
  expect(sub).toMatch(/ما گدرت أقراها/);
  // Each photo with a copy and a WhatsApp version makes one group (the list shows them a page at a time).
  expect(Number((sum.match(/(\d+)\s*مجموعة/) || [])[1] || 0)).toBeGreaterThanOrEqual(COPIES);
  expect(await page.locator('.group').count()).toBeGreaterThan(0);
  await expect(page.locator('.thumb img').first()).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 60000 });
  await w.expectNotBlank('scan finished');
  const report = await w.finish(); report.case = 'big photo scan'; report.photos = N; report.broken = BROKEN;
  await app.close();
  watch.check(report, REPORT);
});

test('second start still works', async () => {
  test.setTimeout(5 * 60000);
  const { app, w } = await launch('en');
  await w.expectNotBlank('second start');
  const report = await w.finish(); report.case = 'second start';
  await app.close();
  watch.check(report, REPORT);
});
