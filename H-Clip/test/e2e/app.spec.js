'use strict';
// Drives the real app: open a video, find clips, edit one, export, and check
// the files. The speech engine is a stand-in (test/fixtures/fake-whisper.js)
// so this runs anywhere in seconds; the real engine is tested in
// test/integration. Set H_CLIP_SHOTS to a folder to keep screenshots.
const { test, expect, _electron: electron } = require('@playwright/test');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MODELS } = require('../../src/core/models');
const { ffmpegPath, ffprobePath } = require('../../src/core/ffmpeg');

const ROOT = path.join(__dirname, '..', '..');
const SHOTS = process.env.H_CLIP_SHOTS;
const EXE = process.env.H_CLIP_EXECUTABLE;

function makeVideo(file, seconds) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `gradients=s=1280x720:c0=0x5250d4:c1=0xff6a55:c2=0x1b1b2e:x0=0:y0=0:x1=1280:y1=720:speed=0.02:r=30:d=${seconds}`,
    '-f', 'lavfi', '-i', `sine=f=180:d=${seconds}`, '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file]);
  if (r.status !== 0) throw new Error(r.stderr.toString());
}

function dims(file) {
  const r = spawnSync(ffprobePath(), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]);
  return r.stdout.toString().trim();
}

async function launch(work, extraEnv = {}) {
  const models = path.join(work, 'models-home');
  fs.mkdirSync(path.join(models, 'models'), { recursive: true });
  // Stand-in model files of the pinned size (sparse, so they take no disk); the speech engine is faked.
    for (const m of Object.values(MODELS).filter((x) => x.kind === 'speech')) { const f = path.join(models, 'models', m.file); fs.writeFileSync(f, ''); fs.truncateSync(f, m.size); }
  const args = EXE ? [] : [ROOT];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const app = await electron.launch({
    ...(EXE ? { executablePath: EXE } : {}),
    args,
    env: { ...process.env, H_CLIP_USER_DATA: fs.mkdtempSync(path.join(work, 'ud-')), H_CLIP_MODELS: models, H_CLIP_WHISPER: path.join(ROOT, 'test', 'fixtures', 'fake-whisper.js'), ...extraEnv },
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1360, height: 880 });
  await page.waitForSelector('body[data-ready="1"]');
  return { app, page };
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

test('long video to finished clips, Arabic interface', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-e2e-'));
  const video = path.join(work, 'بودكاست الفلوس.mp4');
  makeVideo(video, 150);
  const out = path.join(work, 'out');
  const { app, page } = await launch(work);
  try {
    await page.evaluate((o) => window.hclip.setSettings({ uiLang: 'ar', theme: 'dark', outDir: o }), out);
    await page.reload();
    await page.waitForSelector('body[data-ready="1"]');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await shot(page, 'ar-1-home');

    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, video);
    await page.click('#drop');
    await expect(page.locator('#go')).toBeVisible();
    await page.locator('input[name=language][value=ar]').check({ force: true });
    await page.locator('input[name=length][value=short]').check({ force: true });
    await shot(page, 'ar-2-setup');

    await page.click('#go');
    await expect(page.locator('.clip').first()).toBeVisible({ timeout: 120000 });
    const n = await page.locator('.clip').count();
    expect(n).toBeGreaterThan(1);
    await expect(page.locator('#cap')).toBeAttached();
    // Iraqi letters come through to the transcript panel.
    await expect(page.locator('#words')).not.toBeEmpty();
    await page.click('#pp');
    await page.waitForTimeout(1500);
    await page.click('#pp');
    await shot(page, 'ar-3-studio');

    // Edit: title, style, trim by a sentence, framing.
    await page.fill('#ttl', 'السر اللي غيّر حياتي');
    // The settings beside the player sit on three tabs: Edit, Captions, Format.
    await page.click('[data-tab="captions"]');
    await page.locator('input[name=cstyle][value=glass]').check({ force: true });
    await page.click('[data-tab="edit"]');
    await page.click('[data-trim="e+"]');
    await page.click('[data-tab="format"]');
    await page.locator('input[name=framing][value=crop]').check({ force: true });
    await page.click('[data-tab="edit"]');
    // Check the doubtful words one by one: fix the first, keep the second as it is.
    const unsure = page.locator('#words button.unsure');
    const before = await unsure.count();
    expect(before).toBeGreaterThan(1);
    await expect(page.locator('#review')).toContainText('تأكد من');
    await page.click('#nextUnsure');
    await expect(page.locator('#words input')).toBeFocused();
    await page.keyboard.type('هوايه');
    await page.keyboard.press('Enter');
    await expect(page.locator('#words input')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#words input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(unsure).toHaveCount(before - 2);
    await expect(page.locator('#words button', { hasText: 'هوايه' })).toHaveCount(1);
    // Escape leaves that word marked and the next press moves on to another one.
    const skipped = await page.locator('#words button.unsure').count();
    await page.click('#nextUnsure');
    await expect(page.locator('#words input')).toBeFocused();
    // A fix typed and then left by clicking play is kept, not thrown away.
    await page.keyboard.type('تجربه');
    await page.click('#pp');
    await expect(page.locator('#words input')).toHaveCount(0);
    await expect(page.locator('#words button', { hasText: 'تجربه' })).toHaveCount(1);
    await expect(unsure).toHaveCount(skipped - 1);
    await expect(page.locator('#reviewLive')).toHaveText(/\S/);
    // One fix can be copied to the same word in the rest of the video.
    const shi = page.locator('#words button').filter({ hasText: /^شي$/ });
    await shi.first().dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('شيء');
    await page.keyboard.press('Enter');
    await expect(page.locator('#fixSame')).toBeVisible();
    await expect(page.locator('#sameFix')).toContainText('«شي»');
    await page.click('#fixSame');
    await expect(page.locator('#fixSame')).toHaveCount(0);
    await expect(shi).toHaveCount(0);
    await shot(page, 'ar-3b-review');
    await page.click('[data-tab="format"]');
    await page.click('#truePv');
    await expect(page.locator('#truePvImg')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 60000 });
    await shot(page, 'ar-4-edit');

    // Export just two clips.
    const boxes = page.locator('[data-pick]');
    for (let i = 2; i < n; i++) await boxes.nth(i).uncheck();
    await page.click('#exportBtn');
    await expect(page.locator('#exOpen')).toBeVisible({ timeout: 180000 });
    await shot(page, 'ar-5-exported');
    const files = fs.readdirSync(out);
    const mp4 = files.filter((f) => f.endsWith('.mp4'));
    expect(mp4.length).toBe(2);
    expect(files.filter((f) => f.endsWith(' - cover.jpg')).length).toBe(2);
    expect(files.filter((f) => f.endsWith('.srt')).length).toBe(2);
    expect(mp4.some((f) => f.includes('السر اللي غيّر حياتي'))).toBe(true);
    for (const f of mp4) expect(dims(path.join(out, f))).toBe('1080,1920');

    // The project is kept: back home it is listed and opens straight to the clips.
    await page.click('#exClose');
    await page.click('#homeBtn');
    await expect(page.locator('.recent-item')).toHaveCount(1);
    await page.click('.recent-item');
    await expect(page.locator('.clip').first()).toBeVisible();
    await expect(page.locator('.clip h3').first()).toHaveText('السر اللي غيّر حياتي');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('English interface, light theme, settings and cancel', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-e2e-'));
  const video = path.join(work, 'Money podcast.mp4');
  makeVideo(video, 90);
  const { app, page } = await launch(work);
  try {
    await page.evaluate((outDir) => window.hclip.setSettings({ uiLang: 'en', theme: 'light', outDir }), path.join(work, 'out'));
    await page.reload();
    await page.waitForSelector('body[data-ready="1"]');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await shot(page, 'en-1-home');
    await page.click('#settingsBtn');
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot(page, 'en-2-settings');
    await page.keyboard.press('Escape');
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, video);
    await page.click('#drop');
    await page.locator('input[name=shape][value="1:1"]').check({ force: true });
    await page.click('#go');
    await expect(page.locator('.clip').first()).toBeVisible({ timeout: 120000 });
    await expect(page.locator('#phone')).toBeVisible();
    await shot(page, 'en-3-studio');
    // No English File/Edit/View menu over the window on Windows and Linux; macOS keeps
    // its app menu, Edit menu (Cmd+C / Cmd+V need it) and Window menu (Cmd+M).
    const menu = await app.evaluate(({ Menu }) => { const m = Menu.getApplicationMenu(); return m ? m.items.length : null; });
    if (process.platform === 'darwin') expect(menu).toBe(3);
    else expect(menu).toBeNull();
    // macOS: Cmd+M and Cmd+W are in the Window menu (Electron's own has no Close).
    if (process.platform === 'darwin') {
      const roles = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[2].submenu.items.map((i) => i.role));
      expect(roles).toEqual(expect.arrayContaining(['minimize', 'close']));
    }
    // Ctrl/Cmd + Plus / Minus / 0 zoom the page, with no menu bar.
    // Sent through the window's own input path (as a real key press is), so the
    // before-input-event handler sees it; Playwright's keyboard skips that handler.
    const mod = process.platform === 'darwin' ? 'meta' : 'control';
    const zoom = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomLevel());
    const press = (k) =>
      app.evaluate(({ BrowserWindow }, [k, mod]) => {
        const wc = BrowserWindow.getAllWindows()[0].webContents;
        wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: [mod] });
        wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: [mod] });
      }, [k, mod]);
    await press('=');
    await expect.poll(zoom).toBe(0.5);
    await press('-');
    await expect.poll(zoom).toBe(0);
    await press('=');
    await press('=');
    await expect.poll(zoom).toBe(1);
    await press('0');
    await expect.poll(zoom).toBe(0);
    // Cancel an export part-way: the sheet says it was cancelled, never "ready".
    await page.click('#exportBtn');
    await page.waitForFunction(() => [...document.querySelectorAll('#exRows .bar-line i')].some((i) => i.style.width));
    // Closing the window mid-export asks first; "Keep working" (the default) keeps it open.
    await app.evaluate(({ dialog, BrowserWindow }) => {
      globalThis.__asked = [];
      dialog.showMessageBox = async (_w, o) => (globalThis.__asked.push({ defaultId: o.defaultId, buttons: o.buttons }), { response: 0 });
      BrowserWindow.getAllWindows()[0].close();
    });
    await expect.poll(() => app.evaluate(() => globalThis.__asked.length)).toBe(1);
    const q = await app.evaluate(() => globalThis.__asked[0]);
    expect(q).toEqual({ defaultId: 0, buttons: ['Keep working', 'Stop and close'] });
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    await page.click('#exCancel');
    await expect(page.locator('#exT')).toHaveText(/^Export cancelled/, { timeout: 60000 });
    await expect(page.locator('#exT')).not.toHaveText(/ready/);
    await shot(page, 'en-3b-export-cancelled');
    await page.click('#exClose');
    // Language switch keeps the work.
    await page.click('#langBtn');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('.clip').first()).toBeVisible();
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
