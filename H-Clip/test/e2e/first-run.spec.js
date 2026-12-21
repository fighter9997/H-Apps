'use strict';
// First run on a fresh computer: no model on disk, so the app downloads it
// before it can listen. The model comes from a local server that behaves like
// a bad home connection: slow, drops once mid-way, then goes quiet once. The
// window is maximized during the download, as people do.
// Checks: the ring and the MB count keep moving, the screen says when it
// retries, the download continues from where it stopped (never from zero),
// the window keeps painting and answering (the card is built once, not per
// packet), and the clips arrive at the end.
const { test, expect, _electron: electron } = require('@playwright/test');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { ffmpegPath } = require('../../src/core/ffmpeg');

const ROOT = path.join(__dirname, '..', '..');
const SHOTS = process.env.H_CLIP_SHOTS;
const EXE = process.env.H_CLIP_EXECUTABLE;
const SIZE = 24 * 1024 * 1024;
const DATA = crypto.randomBytes(SIZE);
const SHA = crypto.createHash('sha256').update(DATA).digest('hex');

// ~3 MB/s. Request 1 drops at 35%, request 2 goes quiet at 70%, request 3 finishes.
function badConnection() {
  const log = [];
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-/.exec(req.headers.range || '');
    const from = m ? Number(m[1]) : 0;
    log.push({ from, at: Date.now() });
    const n = log.length;
    const body = DATA.subarray(from);
    res.writeHead(m ? 206 : 200, { 'Content-Length': body.length, 'Content-Type': 'application/octet-stream' });
    let pos = 0;
    const timer = setInterval(() => {
      if (res.destroyed) return clearInterval(timer);
      if (n === 1 && from + pos >= SIZE * 0.35) {
        clearInterval(timer);
        return req.socket.destroy();
      }
      if (n === 2 && from + pos >= SIZE * 0.7) return; // quiet, never closes
      if (pos >= body.length) {
        clearInterval(timer);
        return res.end();
      }
      res.write(body.subarray(pos, pos + 64 * 1024));
      pos += 64 * 1024;
    }, 20);
    res.on('close', () => clearInterval(timer));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, log, url: `http://127.0.0.1:${server.address().port}/ggml-ar.bin` })));
}

function makeVideo(file, seconds) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x5250d4:s=640x360:r=25:d=${seconds}`, '-f', 'lavfi', '-i', `sine=f=180:d=${seconds}`, '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file]);
  if (r.status !== 0) throw new Error(r.stderr.toString());
}

test('first run: model downloads over a slow connection that drops, and the window keeps working', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-clip-first-'));
  const video = path.join(work, 'first run.mp4');
  makeVideo(video, 90);
  const net = await badConnection();
  const specs = path.join(work, 'specs.json');
  fs.writeFileSync(specs, JSON.stringify({ 'whisper-ar': { url: net.url, sha256: SHA, size: SIZE } }));
  const modelsHome = path.join(work, 'models-home'); // empty: a fresh install
  const args = EXE ? [] : [ROOT];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const app = await electron.launch({
    ...(EXE ? { executablePath: EXE } : {}),
    args,
    env: { ...process.env, H_CLIP_USER_DATA: path.join(work, 'ud'), H_CLIP_MODELS: modelsHome, H_CLIP_TEST_MODELS: specs, H_CLIP_STALL_MS: '2500', H_CLIP_WHISPER: path.join(ROOT, 'test', 'fixtures', 'fake-whisper.js') },
  });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector('body[data-ready="1"]');
    await page.evaluate(() => window.hclip.setSettings({ uiLang: 'en', theme: 'dark' }));
    await page.reload();
    await page.waitForSelector('body[data-ready="1"]');
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, video);
    await page.click('#drop');
    await page.locator('input[name=language][value=ar]').check({ force: true });
    // Count progress messages reaching the window.
    await page.evaluate(() => { window.__updates = 0; window.hclip.onTask(() => window.__updates++); });
    await page.click('#go');
    await expect(page.locator('.stages li.now')).toContainText('Downloading', { timeout: 15000 });
    await page.evaluate(() => { window.__card = document.querySelector('.work-card'); });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());

    const seen = [];
    const t0 = Date.now();
    let sawRetry = false;
    let shotTaken = false;
    while (Date.now() - t0 < 120000) {
      // Each look must come back quickly: a window flooded with work would not answer.
      const s = await Promise.race([
        page.evaluate(() => {
          const card = document.querySelector('.work-card');
          const r = card && card.getBoundingClientRect();
          return {
            stage: (document.querySelector('.stages li.now span:nth-child(2)') || {}).textContent || '',
            val: (document.querySelector('.stages li.now .val') || {}).textContent || '',
            pct: Number(((document.querySelector('#pct') || {}).textContent || '').replace('%', '')),
            same: card === window.__card,
            visible: Boolean(r && r.width > 100 && r.height > 100),
            clips: document.querySelectorAll('.clip').length,
          };
        }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('The window did not answer within 3 s')), 3000)),
      ]);
      if (s.clips) break;
      if (!/Downloading/.test(s.stage)) {
        await page.waitForTimeout(250);
        continue;
      }
      expect(s.visible, 'the progress card is on screen').toBe(true);
      expect(s.same, 'the card is updated in place, not rebuilt').toBe(true);
      seen.push(s);
      if (/trying again/.test(s.val)) sawRetry = true;
      if (!shotTaken && s.pct >= 50 && SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, 'first-run-download.png') });
        shotTaken = true;
      }
      await page.waitForTimeout(250);
    }
    await expect(page.locator('.clip').first()).toBeVisible({ timeout: 60000 });

    // The ring moved through the download, never backwards, and the MB count showed.
    const pcts = seen.map((s) => s.pct);
    expect(new Set(pcts).size).toBeGreaterThan(5);
    for (let i = 1; i < pcts.length; i++) expect(pcts[i]).toBeGreaterThanOrEqual(pcts[i - 1]);
    expect(Math.max(...pcts)).toBeGreaterThanOrEqual(90);
    expect(seen.some((s) => /\d+ \/ 25 MB/.test(s.val))).toBe(true);
    expect(sawRetry, 'the screen said it was trying again').toBe(true);
    // Once bytes flow again the retry message goes away.
    expect(/trying again/.test(seen.at(-1).val)).toBe(false);

    // Three connections: the drop and the silence each continued from where they stopped.
    expect(net.log.length).toBe(3);
    expect(net.log[1].from).toBeGreaterThan(SIZE * 0.3);
    expect(net.log[2].from).toBeGreaterThan(SIZE * 0.6);

    // Progress messages stay a few per second, not one per network packet.
    const updates = await page.evaluate(() => window.__updates);
    const secs = (net.log.at(-1).at - net.log[0].at) / 1000 + 10;
    expect(updates / secs).toBeLessThan(15);

    // The model on disk is the exact file.
    const f = path.join(modelsHome, 'models', 'ggml-ar-dialectal-v2-q5_0.bin');
    expect(crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')).toBe(SHA);
    expect(fs.existsSync(f + '.part')).toBe(false);
  } finally {
    await app.close();
    net.server.close();
  }
});
