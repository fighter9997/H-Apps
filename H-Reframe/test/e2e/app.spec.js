'use strict';
const { test, expect, _electron: electron } = require('@playwright/test');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ffmpegPath } = require('../../src/core/ffmpeg');
const { probe } = require('../../src/core/ffmpeg');

const APP = path.join(__dirname, '..', '..');
const SHOTS = process.env.H_REFRAME_SHOTS || '';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-reframe-e2e-'));
const video = path.join(work, 'مقطع العيد.mp4');
const subs = path.join(work, 'ترجمة.srt');

function ff(args) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
  if (r.status !== 0) throw new Error(r.stderr.toString());
}

test.beforeAll(() => {
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=330:d=6', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  fs.writeFileSync(subs, '1\n00:00:00,500 --> 00:00:05,000\nهلا بيكم، هذي ترجمة تجربة\n', 'utf8');
});

test.afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

async function launch(lang) {
  // H_REFRAME_EXECUTABLE runs the same checks against the installed app.
  const exe = process.env.H_REFRAME_EXECUTABLE;
  const args = exe ? [`--lang=${lang}`] : [APP, `--lang=${lang}`];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'h-reframe-ud-'));
  const app = await electron.launch({ args, executablePath: exe || undefined, env: { ...process.env, H_REFRAME_USER_DATA: userData } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForSelector('body[data-ready="1"]');
  return { app, page, errors };
}

async function stubOpen(app, filePath) {
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
  }, filePath);
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
}

test('Arabic flow: pick video, preview, captions, crop, export every file', async () => {
  const { app, page, errors } = await launch('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#exportBtn')).toHaveText('طلّع النسخ');

  // Export without a video gives a clear message.
  await page.click('#exportBtn');
  await expect(page.locator('#exportMsg')).toHaveText('اختار فيديو أول');

  await stubOpen(app, video);
  await page.click('#pickVideo');
  // The first run of a new app's bundled ffprobe can be slow while macOS checks it.
  await expect(page.locator('#videoName')).toHaveText('مقطع العيد.mp4', { timeout: 30000 })
    .catch(async (e) => { throw new Error(`${e.message}\nApp said: ${await page.locator('#videoMsg').textContent()}`); });
  await expect(page.locator('#fSize')).toHaveText('1280×720');
  await expect(page.locator('#fLen')).toHaveText('0:06');
  await expect(page.locator('#previewImg')).toHaveAttribute('src', /^data:image\/jpeg/);

  // Captions from a file.
  await page.click('text=من ملف SRT أو VTT');
  await stubOpen(app, subs);
  await page.click('#pickSubs');
  await expect(page.locator('#capInfo')).toHaveText('1 سطر من ترجمة.srt');
  await page.check('#writeSrt');

  // Preview follows the platform picked and is portrait for TikTok.
  await page.selectOption('#previewPlatform', 'tiktok');
  await page.locator('#previewTime').fill('2');
  await expect.poll(async () => page.locator('#previewImg').evaluate((i) => (i.dataset.platform === 'tiktok' ? i.naturalHeight / i.naturalWidth : 0))).toBeGreaterThan(1.7);
  await page.locator('#thumbTitle').fill('عنوان تجربة');
  await shot(page, 'ar-light.png');

  // Crop shows the focus sliders.
  await expect(page.locator('#focusBox')).toBeHidden();
  await page.click('text=تكبير وقص');
  await expect(page.locator('#focusBox')).toBeVisible();
  await page.locator('#focusX').fill('0.2');

  // Bad trim time is caught before export.
  await page.fill('#trimStart', 'abc');
  await expect(page.locator('#trimMsg')).toHaveText('الوقت مو مضبوط');
  await page.fill('#trimStart', '0:01');
  await page.fill('#trimEnd', '0:05');

  const out = path.join(work, 'out ar');
  await stubOpen(app, out);
  await page.click('#pickOut');
  await expect(page.locator('#outDir')).toHaveText(out);
  await page.click('#exportBtn');
  await expect(page.locator('#exportMsg')).toHaveText(/خلصت\. \d+ ملف جاهز\./, { timeout: 200000 });
  await expect(page.locator('#openOut')).toBeVisible();

  const files = fs.readdirSync(out).sort();
  // youtube, tiktok, reels, shorts (default picks): 4 videos, 4 srt, 2 thumbnails (16:9 and 9:16)
  expect(files.filter((f) => f.endsWith('.mp4'))).toHaveLength(4);
  expect(files.filter((f) => f.endsWith('.srt'))).toHaveLength(4);
  expect(files.filter((f) => f.endsWith('.jpg'))).toHaveLength(2);
  const tiktok = await probe(path.join(out, 'مقطع العيد - TikTok.mp4'));
  expect([tiktok.width, tiktok.height]).toEqual([1080, 1920]);
  expect(Math.abs(tiktok.duration - 4)).toBeLessThan(0.2);
  await shot(page, 'ar-done-light.png');

  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'ar-done-dark.png');
  expect(errors).toEqual([]);
  await app.close();
});

test('English, dark mode and stopping an export', async () => {
  const { app, page, errors } = await launch('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('#exportBtn')).toHaveText('Make the versions');
  await page.click('#langBtn');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.click('#langBtn');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  await page.emulateMedia({ colorScheme: 'dark' });
  await stubOpen(app, video);
  await page.click('#pickVideo');
  await expect(page.locator('#previewImg')).toHaveAttribute('src', /^data:image\/jpeg/);
  await shot(page, 'en-dark.png');

  // Pick every platform, then stop part way.
  for (const box of await page.locator('#platforms input').all()) await box.check();
  const out = path.join(work, 'out en');
  await stubOpen(app, out);
  await page.click('#pickOut');
  await page.click('#exportBtn');
  await expect(page.locator('#cancelBtn')).toBeVisible();
  await expect(page.locator('#jobs li')).not.toHaveCount(0);
  await page.click('#cancelBtn');
  await expect(page.locator('#exportMsg')).toHaveText('Stopped. Unfinished files were removed.', { timeout: 60000 });
  await expect(page.locator('#exportBtn')).toBeEnabled();
  // Every file left behind is complete and playable.
  for (const f of fs.existsSync(out) ? fs.readdirSync(out) : []) {
    const o = await probe(path.join(out, f));
    expect(o.width).toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
  await app.close();
});

// A long screen recording with no length in its header is read through once.
// The window says how far it has got, and a video picked while that runs is
// the one that stays: before, the long one finished later and replaced it.
test('a long recording shows its length being measured, and a newer pick wins', async () => {
  test.skip(process.platform === 'win32', 'the slow-ffmpeg stand-in is a shell script');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-reframe-e2e-long-'));
  const piece = path.join(dir, 'piece.webm');
  const vp8 = ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-f', 'webm'];
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=2', '-f', 'lavfi', '-i', 'sine=d=2', '-shortest', ...vp8, 'pipe:1'], { maxBuffer: 1 << 26 });
  fs.writeFileSync(piece, r.stdout);
  fs.writeFileSync(path.join(dir, 'list.txt'), Array(150).fill("file 'piece.webm'").join('\n'));
  const long = path.join(dir, 'تسجيل الشاشة.webm');
  const c = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-c', 'copy', '-f', 'webm', 'pipe:1'], { maxBuffer: 1 << 28 });
  fs.writeFileSync(long, c.stdout);
  // Stands in for a slow disk: the pass that reads the whole file waits 3 s first.
  const slow = path.join(dir, 'slow-ffmpeg.sh');
  fs.writeFileSync(slow, `#!/bin/sh\nfor a in "$@"; do case "$a" in framecrc|null) sleep 3;; esac; done\nexec "${ffmpegPath()}" "$@"\n`);
  fs.chmodSync(slow, 0o755);
  process.env.H_REFRAME_FFMPEG = slow;
  let session;
  try {
    session = await launch('en');
  } finally {
    delete process.env.H_REFRAME_FFMPEG;
  }
  const { app, page, errors } = session;
  await page.evaluate(() => {
    window.__msgs = [];
    const el = document.getElementById('videoMsg');
    new MutationObserver(() => window.__msgs.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // Picked while the long one is still being read: this one must stay.
  await stubOpen(app, long);
  await page.click('#pickVideo');
  await expect(page.locator('#videoMsg')).toHaveText('Reading the video...');
  await stubOpen(app, video);
  await page.click('#pickVideo');
  await expect(page.locator('#videoName')).toHaveText('مقطع العيد.mp4', { timeout: 30000 });
  await page.waitForTimeout(5000);
  await expect(page.locator('#videoName')).toHaveText('مقطع العيد.mp4');
  await expect(page.locator('#fLen')).toHaveText('0:06');

  // Read to the end: the length is found and the window showed it moving.
  await stubOpen(app, long);
  await page.click('#changeVideo');
  await expect(page.locator('#videoName')).toHaveText('تسجيل الشاشة.webm', { timeout: 60000 });
  await expect(page.locator('#fLen')).toHaveText(/^(5:0\d|4:5\d)/);
  const msgs = await page.evaluate(() => window.__msgs);
  expect(msgs.some((m) => /^Measuring the video's length\.\.\. \d+:\d\d so far$/.test(m)), JSON.stringify(msgs)).toBe(true);
  await expect(page.locator('#videoMsg')).toHaveText('');
  expect(errors).toEqual([]);
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
