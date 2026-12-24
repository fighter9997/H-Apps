// First run on a weak computer, against the INSTALLED app (H_REMOVERPHOTO_EXECUTABLE).
// Runs only when H_FIRSTRUN=1 (the "H! first run" workflow sets it). No test
// profile is set: the app uses its real default folder, which the workflow
// points at an Arabic user name. See docs/RELEASE-CHECKLIST.md.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { APP, launch, folder, photo } from './person.js';

const watch = createRequire(import.meta.url)('../../../release-gate/firstrun/watch.js');
test.skip(process.env.H_FIRSTRUN !== '1', 'first-run checks run in the H! first run workflow');
// One long story on one computer: each part goes on even if another failed.
test.describe.configure({ timeout: 25 * 60000 });
const REPORT = process.env.H_FIRSTRUN_REPORT || path.join(APP, 'e2e-results', 'firstrun.json');
const work = process.env.H_FIRSTRUN === '1' ? folder('صور أول تشغيل') : '';

async function start(lang = 'ar') {
  const me = await launch({ lang, args: watch.lowEndArgs(), profile: null, timeout: 120000 });
  const w = await watch.start(me.app, me.page, { name: 'H! RemoverPhoto' });
  /** Ends a part: what was seen goes into the report, and a freeze fails it. */
  const end = async (name, more = {}) => {
    const memory = await me.app.evaluate(({ app }) => app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0) / 1024).catch(() => 0);
    const report = Object.assign(await w.finish(), { case: name, memoryMB: Math.round(memory) }, more);
    console.log(`${name}: longest pause ${report.rendererMaxGapMs} ms, memory at the end ${report.memoryMB} MB ${JSON.stringify(more)}`);
    expect(me.problems, 'no hidden errors').toEqual([]);
    await me.close();
    watch.check(report, REPORT);
  };
  return { me, w, end, page: me.page };
}
const alphas = (r) => r.px.map((p) => p[3]);

test('first start: fresh profile, window not blank, starts fast', async () => {
  const { me, w, end } = await start();
  console.log(`window after ${me.windowMs} ms, ready after ${me.readyMs} ms`);
  expect(me.readyMs, 'the app was ready within 20 seconds').toBeLessThan(20000);
  await w.expectNotBlank('first start');
  const at = await me.app.evaluate(({ app }) => app.getPath('userData'));
  console.log('profile folder:', at);
  if (process.env.H_EXPECT_PROFILE) expect(at).toContain(process.env.H_EXPECT_PROFILE);
  await expect(me.page.locator('#pick')).toHaveText('اختر صورة');
  expect(await me.page.evaluate(() => crossOriginIsolated), 'the AI can use every core').toBe(true);
  await end('first start', { windowMs: me.windowMs, readyMs: me.readyMs });
});

test('a broken photo, then four good ones: cut out, new colour, saved', async () => {
  const { me, w, end, page } = await start();
  const broken = path.join(work, 'صورة خربانة.jpg');
  fs.writeFileSync(broken, fs.readFileSync(photo(work, 'dog.jpg')).subarray(0, 300));
  await me.pick(broken);
  await expect(page.locator('#toast span')).toContainText('صورة خربانة.jpg', { timeout: 60000 });
  const said = await page.locator('#toast span').textContent();
  console.log('message for a broken photo:', said);
  expect(said, 'no code error shown to the user').not.toMatch(/Error|undefined|\.js/);

  const names = ['horse.jpg', 'dog.jpg', 'bird.jpg', 'vase.jpg'].map((n, i) => photo(work, n, ['حصان.jpg', 'كلب.jpg', 'طير.jpg', 'مزهرية.jpg'][i]));
  const began = Date.now();
  await me.pick(names);
  await me.ready(10 * 60000);
  const first = Date.now() - began;
  await w.expectNotBlank('first photo cut out');
  await me.allReady(4, 15 * 60000);
  const all = Date.now() - began;
  let r = await me.look(await me.save(path.join(work, 'حصان بلا خلفية.png')), [[0.02, 0.02], [0.98, 0.7], [0.5, 0.85]]);
  expect([r.w, r.h]).toEqual([1024, 789]);
  expect(alphas(r)).toEqual([0, 0, 255]);
  await page.click('[data-value="#D6A44A"]');
  await page.click('[data-shadow=soft]');
  await page.click('[data-tab=size]');
  await page.click('[data-frame=square]');
  await w.expectNotBlank('new background');
  const out = path.join(work, 'كل النتائج');
  fs.mkdirSync(out, { recursive: true });
  await me.chooseFolder(out);
  await page.click('#btnSaveAll');
  await page.waitForTimeout(1500);
  await page.click('#btnWhere');
  await expect(page.locator('#dlgSave')).toBeHidden({ timeout: 5 * 60000 });
  const files = fs.readdirSync(out);
  expect(files.sort()).toEqual(['حصان-edited.png', 'كلب-edited.png', 'طير-edited.png', 'مزهرية-edited.png'].sort());
  for (const f of files) { r = await me.look(path.join(out, f), [[0.01, 0.01]]); expect(r.w, f).toBe(r.h); expect(r.px[0].slice(0, 3), f).toEqual([0xd6, 0xa4, 0x4a]); }
  await page.waitForTimeout(2000);
  await end('four photos', { firstPhotoMs: first, fourPhotosMs: all });
});

test('erase an object, then sharpen: honest progress, stop in the middle', async () => {
  const { me, w, end, page } = await start();
  await me.pick(photo(work, 'dog.jpg', 'كلب.jpg'), '#pickErase');
  await expect(page.locator('#fileInfo')).toContainText('×', { timeout: 60000 });
  const [pw, ph] = await page.evaluate(() => document.querySelector('#fileInfo').textContent.match(/(\d+) × (\d+)/).slice(1).map(Number));
  const file = path.join(work, 'قبل.png'), spots = [[0.87, 0.17]];
  const before = await me.look(await me.save(file, { format: 'png' }), spots);
  await me.rub(await me.spot(0.84, 0.17, pw, ph), await me.spot(0.9, 0.17, pw, ph), 30);
  const t0 = Date.now();
  await page.click('#btnErase');
  await me.ready(10 * 60000);
  const erase = Date.now() - t0;
  const after = await me.look(await me.save(path.join(work, 'بعد.png'), { format: 'png' }), spots);
  expect(after.px[0]).not.toEqual(before.px[0]);

  await page.click('[data-tab=enhance]');
  await page.click('#btnEnhance');
  const percent = async () => Number((await page.locator('#statusText').textContent()).match(/(\d+)%/)?.[1] || 0);
  let last = 0, moved = Date.now();
  while (last < 8) {
    const n = await percent();
    if (n > last) { w.noteProgress(n); last = n; moved = Date.now(); }
    if (Date.now() - moved > 3 * 60000) throw new Error(`progress did not move for 3 minutes (at ${last}%)`);
    await page.waitForTimeout(300);
  }
  const t1 = Date.now();
  await page.click('#btnStop');
  await me.ready(60000);
  const stopMs = Date.now() - t1;
  console.log(`stopped after ${stopMs} ms`);
  expect(stopMs).toBeLessThan(15000);
  await expect(page.locator('#btnEnhance')).toBeEnabled();
  await end('erase and stop sharpening', { eraseMs: erase, stopMs });
});

test('sharpen to the end, with every percent honest', async () => {
  const { me, w, end, page } = await start();
  await me.pick(photo(work, 'bird.jpg', 'طير.jpg'), '#pickEnhance');
  await page.waitForSelector('#enhanceSize button');
  await page.click('#enhanceSize button:nth-child(1)');
  const t0 = Date.now();
  await page.click('#btnEnhance');
  let last = 0, moved = Date.now();
  for (;;) {
    if (await page.evaluate(() => document.querySelector('#status').hidden && !document.querySelector('#btnUndo').disabled)) break;
    expect(await page.locator('#btnRetry').isVisible(), await page.locator('#statusText').textContent()).toBe(false);
    const n = Number((await page.locator('#statusText').textContent()).match(/(\d+)%/)?.[1] || 0);
    if (n > last) { w.noteProgress(n); last = n; moved = Date.now(); }
    if (Date.now() - moved > 3 * 60000) throw new Error(`progress did not move for 3 minutes (at ${last}%)`);
    await page.waitForTimeout(500);
  }
  await w.expectNotBlank('sharpened');
  await page.waitForTimeout(1500);
  await end('sharpen to the end', { sharpenMs: Date.now() - t0 });
});

test('a 12 megapixel phone photo with the internet cut off', async () => {
  const { me, end, page } = await start();
  // The app must not need the internet: the firewall or the line is really cut.
  console.log('internet really cut:', watch.runHook('H_NET_CUT'));
  try {
    const bytes = await page.evaluate(async (b64) => {
      const b = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
      const c = new OffscreenCanvas(4032, 3024);
      c.getContext('2d').drawImage(b, 0, 0, 4032, 3024);
      const out = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer());
      let s = '';
      for (let i = 0; i < out.length; i += 32768) s += String.fromCharCode(...out.subarray(i, i + 32768));
      return btoa(s);
    }, fs.readFileSync(photo(work, 'dog.jpg')).toString('base64'));
    const big = path.join(work, 'صورة من الموبايل.jpg');
    fs.writeFileSync(big, Buffer.from(bytes, 'base64'));
    const t0 = Date.now();
    await me.pick(big);
    await me.ready(10 * 60000);
    const ms = Date.now() - t0;
    await expect(page.locator('#fileInfo')).toContainText('4032 × 3024');
    // Touching up a big photo must stay smooth too.
    await page.click('[data-tab=edges]');
    await me.rub(await me.spot(0.68, 0.42, 4032, 3024), await me.spot(0.72, 0.42, 4032, 3024), 40);
    await page.click('#btnUndo');
    await page.click('[data-tab=bg]');
    const r = await me.look(await me.save(path.join(work, 'كبيرة.png')), [[0.7, 0.42], [0.06, 0.06]]);
    expect([r.w, r.h]).toEqual([4032, 3024]);
    expect(alphas(r)).toEqual([255, 0]);
    await end('12 megapixels, no internet', { cutMs: ms });
  } finally { watch.runHook('H_NET_RESTORE'); }
});

test('second start: remembers the language and still starts', async () => {
  let { me, w, end, page } = await start();
  await page.selectOption('#lang', 'en');
  await page.waitForTimeout(3000);
  await me.app.close();
  ({ me, w, end, page } = await start());
  await expect(page.locator('#pick')).toHaveText('Choose a photo');
  await page.selectOption('#lang', 'ar');
  await w.expectNotBlank('second start');
  await page.waitForTimeout(1500);
  await end('second start', { readyMs: me.readyMs });
});
