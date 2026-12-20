'use strict';
// Accessibility: axe-core (WCAG 2.2 A and AA rules) on every screen, in
// Arabic and English, light and dark. Fails on serious or critical issues.
const { test, expect, _electron: electron } = require('@playwright/test');
const AXE = require('node:fs').readFileSync(require.resolve('axe-core'), 'utf8');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MODELS } = require('../../src/core/models');
const { ffmpegPath } = require('../../src/core/ffmpeg');

const ROOT = path.join(__dirname, '..', '..');
// Runs from source; the built-app pass covers the flows in app.spec.js.
test.skip(!!process.env.H_CLIP_EXECUTABLE, 'accessibility runs from source');

async function check(page, label) {
  // Electron pages can't be opened by AxeBuilder, so axe-core runs in the page itself.
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(AXE);
  const r = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }));
  const bad = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  const report = bad.map((v) => `${label}: ${v.id} (${v.impact}) ${v.help}\n  ${v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' ' + (n.failureSummary || '').split('\n').slice(0, 2).join(' ')).join('\n  ')}`).join('\n');
  if (report) console.log(report);
  return bad.length;
}

for (const [lang, theme] of [['ar', 'dark'], ['ar', 'light'], ['en', 'dark'], ['en', 'light']]) {
  test(`no serious accessibility issues: ${lang} ${theme}`, async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-a11y-'));
    const video = path.join(work, 'talk.mp4');
    const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25:d=150', '-f', 'lavfi', '-i', 'sine=d=150', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', video]);
    if (r.status !== 0) throw new Error(r.stderr.toString());
    const models = path.join(work, 'm');
    fs.mkdirSync(path.join(models, 'models'), { recursive: true });
    // Stand-in model files of the pinned size (sparse, so they take no disk); the speech engine is faked.
    for (const m of Object.values(MODELS).filter((x) => x.kind === 'speech')) { const f = path.join(models, 'models', m.file); fs.writeFileSync(f, ''); fs.truncateSync(f, m.size); }
    const args = [ROOT];
    if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
    const app = await electron.launch({ args, env: { ...process.env, H_CLIP_USER_DATA: path.join(work, 'ud'), H_CLIP_MODELS: models, H_CLIP_WHISPER: path.join(ROOT, 'test', 'fixtures', 'fake-whisper.js') } });
    try {
      const page = await app.firstWindow();
      await page.setViewportSize({ width: 1280, height: 860 });
      // Screens fade in; check them as they look once settled.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForSelector('body[data-ready="1"]');
      await page.evaluate((o) => window.hclip.setSettings(o), { uiLang: lang, theme, outDir: path.join(work, 'out') });
      await page.reload();
      await page.waitForSelector('body[data-ready="1"]');
      let n = await check(page, 'home');
      await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, video);
      await page.click('#drop');
      await expect(page.locator('#go')).toBeVisible();
      n += await check(page, 'setup');
      await page.click('#go');
      await expect(page.locator('.clip').first()).toBeVisible({ timeout: 120000 });
      n += await check(page, 'studio');
      await page.click('#settingsBtn');
      await expect(page.getByRole('dialog')).toBeVisible();
      n += await check(page, 'settings');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const boxes = page.locator('[data-pick]');
      const total = await boxes.count();
      for (let i = 1; i < total; i++) await boxes.nth(i).uncheck();
      await page.click('#exportBtn');
      await expect(page.locator('#exOpen')).toBeVisible({ timeout: 180000 });
      n += await check(page, 'export');
      expect(n).toBe(0);
    } finally {
      await app.close();
      fs.rmSync(work, { recursive: true, force: true });
    }
  });
}
