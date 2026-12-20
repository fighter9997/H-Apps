// Opens the Plainsy Safari web build in WebKit and Chromium at iPhone size,
// goes through the main flows like a person would, and saves a screenshot of
// each step plus a report. Usage: node run.mjs <build/site> <fixtures> <out>
// Set CHROMIUM_PATH to use an installed Chromium; ENGINES=chromium to limit.
import { chromium, webkit, devices } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const [webDir, fixturesDir, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });

const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain',
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let file = path.join(webDir, decodeURIComponent(url.pathname));
  if (!file.startsWith(webDir)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(8765, r));
const base = 'http://localhost:8765/';

const report = { runs: [], failures: [] };
const fixtures = ['photo.jpg', 'ids.jpg', 'c2pa.jpg', 'photo.heic', 'makernote.jpg'].map((f) => path.join(fixturesDir, f));

async function run(name, browserType, colorScheme, launch = {}) {
  const log = { name, steps: [], console: [], badResponses: [], timings: {}, checks: {} };
  report.runs.push(log);
  const browser = await browserType.launch(launch);
  const context = await browser.newContext({ ...devices['iPhone 14'], locale: 'ar', colorScheme });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') log.console.push(m.text()); });
  page.on('pageerror', (e) => log.console.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) log.badResponses.push(`${r.status()} ${r.url()}`); });

  let n = 0;
  const shot = async (label, full = false) => {
    n += 1;
    await page.waitForTimeout(1200); // let the motion finish
    await page.screenshot({ path: path.join(outDir, `${name}-${String(n).padStart(2, '0')}-${label}.png`), fullPage: full });
  };
  const step = async (label, fn) => {
    const t0 = Date.now();
    try {
      await fn();
      log.steps.push({ label, ok: true, ms: Date.now() - t0 });
    } catch (e) {
      log.steps.push({ label, ok: false, error: String(e).slice(0, 400) });
      report.failures.push(`${name}: ${label}: ${String(e).slice(0, 200)}`);
      await page.screenshot({ path: path.join(outDir, `${name}-FAILED-${label}.png`) }).catch(() => {});
      throw e;
    }
  };
  const expect = (cond, what) => { if (!cond) throw new Error(what); };
  const idle = () => page.waitForFunction(() => !document.querySelector('.item[data-status=analyzing], .item[data-status=cleaning]'), null, { timeout: 30000 });

  try {
    await step('open', async () => {
      const t0 = Date.now();
      await page.goto(base);
      await page.waitForFunction(() => window.plainsyReady === true, null, { timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      log.timings.firstLoadMs = Date.now() - t0;
      await shot('home');
    });

    await step('picker-sits-on-its-button', async () => {
      // Safari opens its photo menu from the element that was tapped. The
      // file input must cover the button, so the menu comes out of it.
      const boxes = await page.evaluate(() => [...document.querySelectorAll('.picker')].filter((p) => p.offsetParent).map((p) => {
        const a = p.getBoundingClientRect();
        const b = p.querySelector('input').getBoundingClientRect();
        return { button: [a.x, a.y, a.width, a.height], input: [b.x, b.y, b.width, b.height] };
      }));
      log.checks.pickers = boxes;
      expect(boxes.length > 0, 'no visible picker');
      for (const { button, input } of boxes) {
        expect(button.every((v, i) => Math.abs(v - input[i]) < 1.5), `input ${input} is not on its button ${button}`);
      }
      // Nothing else covers the middle of the button.
      const hit = await page.evaluate(() => {
        const r = document.querySelector('#pick-main').getBoundingClientRect();
        const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el?.tagName + (el?.type ? `:${el.type}` : '');
      });
      log.checks.tapTarget = hit;
      expect(hit === 'INPUT:file', `the button's centre hits ${hit}`);
    });

    await step('add-photos', async () => {
      const t0 = Date.now();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#pick-main').click()]);
      await chooser.setFiles(fixtures);
      await page.locator('.item').nth(fixtures.length - 1).waitFor();
      await idle();
      log.timings.analyseFiveMs = Date.now() - t0;
      log.checks.statuses = await page.$$eval('.item', (els) => els.map((e) => e.dataset.status));
      expect(log.checks.statuses.every((s) => s === 'ready'), `statuses ${log.checks.statuses}`);
      await shot('list');
    });

    await step('details', async () => {
      const t0 = Date.now();
      await page.locator('.item').first().click();
      await page.locator('#details .group').first().waitFor();
      log.timings.openDetailsMs = Date.now() - t0;
      log.checks.groups = await page.$$eval('#details .group h3', (els) => els.map((e) => e.textContent.trim()));
      log.checks.location = await page.locator('#details .loc').isVisible();
      expect(log.checks.location, 'no location card for photo.jpg');
      // Open in Maps is a plain link (iPhone: Apple Maps), nothing is fetched.
      log.checks.mapLink = await page.locator('#details .loc a[data-map]').getAttribute('href');
      expect(/^https:\/\/maps\.apple\.com\/\?ll=-?\d+\.\d{6},-?\d+\.\d{6}&q=/.test(log.checks.mapLink || ''), `map link ${log.checks.mapLink}`);
      expect(await page.locator('#details [data-one=copy-loc]').isVisible(), 'no copy button');
      await shot('details');
      await page.locator('#details .loc-actions').scrollIntoViewIfNeeded();
      await shot('details-location');
      await page.locator('#details').evaluate((el) => el.scrollTo(0, 0));
      await page.locator('#details').evaluate((el) => el.scrollBy(0, 700));
      await shot('details-scrolled');
    });

    await step('clean-one', async () => {
      await page.locator('[data-one=clean]').click();
      await page.locator('#details .verified').waitFor({ timeout: 30000 });
      await shot('details-cleaned');
    });

    await step('back', async () => {
      await page.locator('#details-back').click();
      await page.waitForFunction(() => document.getElementById('details').hidden, null, { timeout: 5000 });
      await shot('back-to-list');
    });

    await step('ids-and-c2pa', async () => {
      await page.locator('.item').nth(1).click();
      await page.getByText('معرّفات المستند').first().waitFor();
      await shot('ids-details');
      await page.locator('#details').evaluate((el) => el.scrollBy(0, 700));
      await shot('ids-details-scrolled');
      await page.locator('#details-back').click();
      await page.waitForFunction(() => document.getElementById('details').hidden);
      await page.locator('.item').nth(2).click();
      await page.getByText('مصدر المحتوى').first().waitFor();
      await page.locator('#details').evaluate((el) => el.scrollBy(0, 600));
      await shot('c2pa-details');
      await page.locator('#details-back').click();
      await page.waitForFunction(() => document.getElementById('details').hidden);
    });

    await step('clean-all', async () => {
      const t0 = Date.now();
      await page.locator('[data-act=clean]').click();
      await page.locator('.done-banner').waitFor({ timeout: 60000 });
      log.timings.cleanRestMs = Date.now() - t0;
      log.checks.cleanedNames = await page.evaluate(() => [...document.querySelectorAll('.item')].map((e) => e.dataset.status));
      expect(log.checks.cleanedNames.every((s) => s === 'cleaned'), `after cleaning ${log.checks.cleanedNames}`);
      await shot('all-cleaned');
    });

    await step('text', async () => {
      const t0 = Date.now();
      await page.locator('[data-go=text]').click();
      await page.locator('#tab-text').waitFor();
      log.timings.switchTabMs = Date.now() - t0;
      await shot('text');
      await page.locator('#text-input').fill('**مرحبا**​ بالعالم — “نص”… ');
      await page.locator('#clean-text').click();
      await page.locator('#text-result').waitFor();
      log.checks.cleanedText = await page.locator('#text-output').textContent();
      expect(log.checks.cleanedText.includes('مرحبا بالعالم'), `cleaned text: ${log.checks.cleanedText}`);
      await shot('text-cleaned');
    });

    await step('settings', async () => {
      await page.locator('#open-settings').click();
      await page.locator('#settings').waitFor();
      await shot('settings');
      await page.locator('#seg-lang [data-value=en]').click();
      await page.getByText('Appearance').waitFor();
      await shot('settings-english');
      await page.locator('#seg-lang [data-value=ar]').click();
      await page.locator('#scrim').click({ position: { x: 20, y: 40 } });
      await page.waitForFunction(() => document.getElementById('settings').hidden);
      await page.locator('[data-go=photos]').click();
      await shot('photos-again');
    });

    await step('offline-reload', async () => {
      const state = await page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return 'no service worker support';
        await navigator.serviceWorker.register('plainsy_sw.js');
        const sw = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 20000))]);
        return sw && sw.active ? 'active' : 'not active';
      });
      log.serviceWorker = state;
      if (state !== 'active') throw new Error(`service worker ${state}`);
      await page.waitForTimeout(1500);
      await context.setOffline(true);
      await page.reload();
      await page.waitForFunction(() => window.plainsyReady === true, null, { timeout: 20000 });
      await shot('offline');
      await context.setOffline(false);
    });

    await step('share-target', async () => {
      // What Android's Share menu does with the installed web app: a form
      // POST to the share address, which the worker answers by opening the
      // app with the photo waiting.
      await Promise.all([
        page.waitForURL(/\?shared=1$/, { timeout: 15000 }).catch(() => {}),
        page.evaluate(async () => {
          const bytes = await (await fetch('favicon.png')).blob();
          const data = new DataTransfer();
          data.items.add(new File([bytes], 'shared-photo.png', { type: 'image/png' }));
          const form = document.createElement('form');
          form.method = 'post';
          form.enctype = 'multipart/form-data';
          form.action = 'share-target';
          const input = document.createElement('input');
          input.type = 'file';
          input.name = 'photos';
          input.files = data.files;
          form.append(input);
          document.body.append(form);
          form.submit();
        }),
      ]);
      await page.waitForFunction(() => window.plainsyReady === true, null, { timeout: 20000 });
      await page.locator('.item', { hasText: 'shared-photo.png' }).waitFor({ timeout: 15000 });
      const left = await page.evaluate(async () => (await (await caches.open('plainsy-shared')).keys()).length);
      log.checks.shareTarget = { url: page.url(), left };
      expect(left === 0, `shared files left behind: ${left}`);
      await page.waitForFunction(() => !location.search.includes('shared'), null, { timeout: 5000 });
      await shot('shared');
    });
  } catch {
    // Recorded in the report; carry on with the next browser.
  } finally {
    await browser.close();
  }
}

const engines = (process.env.ENGINES ?? 'webkit,chromium').split(',');
const chromeLaunch = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};
if (engines.includes('webkit')) {
  await run('webkit-light', webkit, 'light');
  await run('webkit-dark', webkit, 'dark');
}
if (engines.includes('chromium')) {
  await run('chromium-light', chromium, 'light', chromeLaunch);
  await run('chromium-dark', chromium, 'dark', chromeLaunch);
}

server.close();
for (const r of report.runs) {
  if (r.console.length) report.failures.push(`${r.name}: console errors: ${r.console.join(' | ').slice(0, 300)}`);
  if (r.badResponses.length) report.failures.push(`${r.name}: bad responses: ${r.badResponses.join(' | ').slice(0, 300)}`);
}
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.failures.length ? 1 : 0);
