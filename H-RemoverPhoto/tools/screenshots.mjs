// Takes the README pictures from the running app.
// Usage: CHROME=/path/to/chrome node tools/screenshots.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { chromium } from 'playwright-core';

const top = path.join(import.meta.dirname, '..');
const server = spawn(process.execPath, [path.join(top, 'tools/serve.mjs'), '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
const url = await new Promise((r) => server.stdout.once('data', (d) => r(String(d).trim())));
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
const phone = { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const shots = [
  ['1-ar-phone', 'ar', phone],
  ['2-ar-cut', 'ar', phone, async (p) => { await open(p, 'dog'); }],
  ['3-hi-size', 'hi', phone, async (p) => { await open(p, 'vase'); await p.click('[data-value="#D6A44A"]'); await p.click('[data-tab=size]'); await p.click('[data-frame=square]'); }],
  ['4-en-desktop', 'en', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }, async (p) => { await open(p, 'horse'); await p.click('[data-value="#A9CCE8"]'); }],
];
async function open(p, name) {
  await p.click(`[data-sample=${name}]`);
  await p.waitForFunction(() => { const d = document.querySelector('#btnDownload'); return !d.hidden && !d.disabled && document.querySelector('#status').hidden; }, null, { timeout: 120000 });
}
for (const [name, lang, options, act] of shots) {
  const page = await (await browser.newContext({ ...options, reducedMotion: 'reduce' })).newPage();
  await page.goto(`${url}${lang}/`);
  await page.waitForTimeout(600);
  await act?.(page);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(top, 'screenshots', `${name}.png`) });
}
await browser.close();
server.kill();
