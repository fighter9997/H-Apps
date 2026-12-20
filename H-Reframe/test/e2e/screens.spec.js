'use strict';
// Takes the screenshots for the README. Runs only when H_REFRAME_SHOTS is set.
const { test, expect, _electron: electron } = require('@playwright/test');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ffmpegPath } = require('../../src/core/ffmpeg');

const SHOTS = process.env.H_REFRAME_SHOTS;
test.skip(!SHOTS, 'screenshots only on request');

test('README screenshots', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-reframe-shots-'));
  const video = path.join(work, 'رحلة البحر.mp4');
  const subs = path.join(work, 'ترجمة.srt');
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'gradients=s=1920x1080:c0=0x5250d4:c1=0xff8fc7:c2=0x5ac8fa:x0=0:y0=0:x1=1920:y1=1080:speed=0.01:r=30:d=12',
    '-f', 'lavfi', '-i', 'sine=f=220:d=12', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  if (r.status !== 0) throw new Error(r.stderr.toString());
  fs.writeFileSync(subs, '1\n00:00:00,000 --> 00:00:12,000\nأحلى يوم بالبحر ويا الأصدقاء\n', 'utf8');
  fs.mkdirSync(SHOTS, { recursive: true });

  for (const [lang, scheme] of [['ar', 'light'], ['ar', 'dark'], ['en', 'light']]) {
    const args = [path.join(__dirname, '..', '..'), `--lang=${lang}`];
    if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
    const app = await electron.launch({ args, env: { ...process.env, H_REFRAME_USER_DATA: fs.mkdtempSync(path.join(work, 'ud-')) } });
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForSelector('body[data-ready="1"]');
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, video);
    await page.click('#pickVideo');
    await page.locator('input[name=cap][value=file]').check({ force: true });
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, subs);
    await page.click('#pickSubs');
    await page.selectOption('#previewPlatform', 'tiktok');
    await page.locator('#previewTime').fill('6');
    await expect(page.locator('#previewImg')).toHaveAttribute('src', /^data:image/);
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, `${lang}-${scheme}.png`) });
    await app.close();
  }
  fs.rmSync(work, { recursive: true, force: true });
});
