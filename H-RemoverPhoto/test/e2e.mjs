// The whole app in a real browser, like a new user: node test/e2e.mjs [part ...]
// CHROME=/path/to/chrome when Playwright's own browser is not installed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as engines from 'playwright-core';

const top = path.join(import.meta.dirname, '..');
const samples = path.join(top, 'web/samples');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'removerphoto-'));
const PHONE = { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

async function serve(...flags) {
  const s = spawn(process.execPath, [path.join(top, 'tools/serve.mjs'), 0, ...flags], { stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise((r) => s.stdout.once('data', (d) => r(String(d).trim())));
  const said = [];
  s.stdout.on('data', (d) => said.push(String(d).trim()));
  return { url, said, stop: () => s.kill() };
}
// BROWSER=webkit runs the engine of Safari and every iPhone, BROWSER=firefox Firefox.
const ENGINE = process.env.BROWSER || 'chromium';
async function visit(server, options = {}) {
  const browser = await engines[ENGINE].launch(ENGINE === 'chromium' ? { executablePath: process.env.CHROME, args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--disable-gpu'] } : {});
  if (ENGINE === 'firefox') { options = { ...options }; delete options.isMobile; }
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'en', acceptDownloads: true, ...options });
  const page = await context.newPage();
  const problems = [], requests = [];
  page.on('pageerror', (e) => problems.push(e.message));
  // Longest time the screen stood still, and when.
  await page.addInitScript(() => {
    window.pause = { ms: 0, at: '' };
    let last = performance.now();
    // Frames, not timers: a page can run its code and still not draw.
    const frame = (now) => {
      const gap = now - last;
      if (gap > window.pause.ms) window.pause = { ms: Math.round(gap), at: document.querySelector('#statusText')?.textContent };
      last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  page.on('request', (r) => requests.push(r));
  // The robot's Safari engine closes the page in about 4 of 10 visits when
  // several cores work (WebKit bug 336143), so here it uses one. The real Safari
  // is tested with all its cores in safari.mjs.
  if (ENGINE === 'webkit') await page.addInitScript(() => localStorage.setItem('one core', '1'));
  await page.goto(server.url);
  const ready = (timeout = 100000) => page.waitForFunction(() => { const d = document.querySelector('#btnDownload'); return !d.hidden && !d.disabled && document.querySelector('#status').hidden; }, null, { timeout });
  const pick = async (files, button = '#pick') => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]); await c.setFiles(files); };
  const save = async (format, res) => {
    await page.click('#btnDownload');
    if (format) await page.click(`[data-format=${format}]`);
    if (res) await page.click(`[data-res=${res}]`);
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#btnSave')]);
    const f = path.join(tmp, `${Date.now()}-${d.suggestedFilename()}`);
    await d.saveAs(f);
    return f;
  };
  // Decode a saved file and read some pixels back, in the browser itself.
  const look = (file, points = []) => page.evaluate(async ([b64, pts]) => {
    const b = await createImageBitmap(await (await fetch(`data:application/octet-stream;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(b.width, b.height), x = c.getContext('2d');
    x.drawImage(b, 0, 0);
    return { w: b.width, h: b.height, px: pts.map(([u, v]) => [...x.getImageData(Math.floor(u * (b.width - 1)), Math.floor(v * (b.height - 1)), 1, 1).data]) };
  }, [fs.readFileSync(file).toString('base64'), points]);
  const rub = async (from, to, steps = 10) => {
    const b = await page.locator('#view').boundingBox();
    await page.mouse.move(b.x + from[0] * b.width, b.y + from[1] * b.height);
    await page.mouse.down();
    await page.mouse.move(b.x + to[0] * b.width, b.y + to[1] * b.height, { steps });
    await page.mouse.up();
  };
  return { browser, context, page, problems, requests, ready, pick, save, look, rub };
}

const parts = {
  async 'cut-out, backgrounds, sizes and formats'() {
    const s = await serve(), v = await visit(s), { page } = v;
    await v.pick(path.join(samples, 'horse.jpg'));
    await v.ready();
    // Top corners and side are background, the middle of the chest is horse.
    const at = [[0.02, 0.02], [0.98, 0.05], [0.98, 0.7], [0.5, 0.85]];
    let r = await v.look(await v.save('png', 'full'), at);
    assert.deepEqual([r.w, r.h], [1024, 789], 'full size kept');
    assert.deepEqual(r.px.map((p) => p[3]), [0, 0, 0, 255]);
    r = await v.look(await v.save('jpeg'), at);
    assert.deepEqual(r.px[0], [255, 255, 255, 255], 'JPG gets white');
    await page.click('[data-value="#2F6DB5"]');
    // Safari can't write WebP, so there the button is not offered. The robot's
    // Firefox never reports a saved WebP; a regular Firefox 162 saves it fine.
    const webp = ENGINE !== 'firefox' && !(await page.evaluate(() => document.querySelector('[data-format=webp]').hidden));
    r = await v.look(await v.save(webp ? 'webp' : 'png'), at);
    assert.ok(Math.abs(r.px[0][0] - 0x2f) < 5 && Math.abs(r.px[0][2] - 0xb5) < 5, `blue: ${r.px[0]}`);
    await page.click('[data-bg=blur]');
    await page.click('[data-tab=size]');
    for (const [frame, ratio] of [['square', 1], ['portrait', 0.8], ['story', 9 / 16], ['wide', 16 / 9], ['passport', 35 / 45], ['visa', 1]]) {
      await page.click(`[data-frame=${frame}]`);
      r = await v.look(await v.save('png', 'small'), at);
      assert.ok(Math.abs(r.w / r.h - ratio) < 0.004, `${frame}: ${r.w}x${r.h}`);
      assert.ok(Math.max(r.w, r.h) <= 1080);
      assert.equal(r.px[0][3], 255, 'blur fills the picture');
    }
    assert.deepEqual(v.problems, []);
    await v.browser.close(); s.stop();
  },
  async 'touch up, undo, and object eraser'() {
    const s = await serve(), v = await visit(s), { page } = v;
    await v.pick(path.join(samples, 'dog.jpg'));
    await v.ready();
    await page.click('[data-tab=edges]');
    await page.waitForTimeout(200);
    const mid = [[0.62, 0.45]];
    const get = async () => { await page.click('[data-tab=bg]'); const r = await v.look(await v.save('png', 'full'), [[0.7, 0.42], [0.06, 0.06]]); await page.click('[data-tab=edges]'); return r.px.map((p) => p[3]); };
    assert.deepEqual(await get(), [255, 0]);
    const ring = [];
    for (let y = 0.36; y < 0.48; y += 0.008) for (let x = 0.65; x < 0.75; x += 0.008) ring.push([x, y]);
    const around = async () => { await page.click('[data-tab=bg]'); return (await v.look(await v.save('png', 'full'), ring)).px.map((p) => p[3]); };
    const first = await around();
    await page.click('[data-tab=edges]');
    // Photo area inside the stage: 18 px margins, 74 px below.
    const spot = (u, w) => page.evaluate(([a, b]) => { const st = document.querySelector('#stage'), W = st.clientWidth, H = st.clientHeight, k = Math.min((W - 36) / 1024, (H - 92) / 749); return [(W / 2 + (a - 0.5) * 1024 * k) / W, (18 + (H - 92) / 2 + (b - 0.5) * 749 * k) / H]; }, [u, w]);
    await v.rub(await spot(0.68, 0.42), await spot(0.72, 0.42));
    assert.deepEqual(await get(), [0, 0], 'brush removes');
    await page.click('[data-brush=keep]');
    await v.rub(await spot(0.04, 0.06), await spot(0.08, 0.06));
    assert.deepEqual(await get(), [0, 255], 'brush brings back');
    await page.click('#btnUndo'); await page.keyboard.press('Control+z');
    assert.deepEqual(await get(), [255, 0], 'undo twice');
    await page.click('#btnRedo');
    assert.deepEqual(await get(), [0, 0], 'redo');
    // The same line, brought back, leaves no trace.
    await v.rub(await spot(0.68, 0.42), await spot(0.72, 0.42));
    const back = await around(), left = back.map((n, i) => first[i] - n).filter((n) => n > 0);
    assert.deepEqual(left, [], 'bring back covers what was removed');
    await page.click('[data-tab=erase]');
    assert.equal(await page.isDisabled('#btnErase'), true);
    const before = await v.look(await v.save('png', 'full'), [[0.87, 0.17], [0.3, 0.9]]);
    await v.rub(await spot(0.84, 0.17), await spot(0.9, 0.17));
    await page.click('#btnErase');
    await v.ready();
    const after = await v.look(await v.save('png', 'full'), [[0.87, 0.17], [0.3, 0.9]]);
    assert.notDeepEqual(after.px[0], before.px[0], 'erased spot changed');
    assert.deepEqual(after.px[1], before.px[1], 'the rest did not');
    await page.click('#btnUndo');
    assert.deepEqual((await v.look(await v.save('png', 'full'), [[0.87, 0.17]])).px[0], before.px[0]);
    assert.deepEqual(v.problems, []);
    void mid;
    await v.browser.close(); s.stop();
  },
  async 'sharpen, with stop'() {
    const s = await serve(), v = await visit(s), { page } = v;
    const small = path.join(samples, 'dog-s.jpg');
    await v.pick(small, '#pickEnhance');
    await page.waitForSelector('#enhanceSize button');
    await page.click('#enhanceSize button:nth-child(3)');
    await page.click('#btnEnhance');
    await page.waitForTimeout(500);
    await v.ready();
    const r = await v.look(await v.save('png', 'full'));
    assert.deepEqual([r.w, r.h], [512, 512]);
    await page.click('#btnUndo');
    assert.equal((await v.look(await v.save('png', 'full'))).w, 128);
    await page.click('#btnHome');
    await v.pick(path.join(samples, 'vase.jpg'), '#pickEnhance');
    await page.waitForSelector('#enhanceSize button');
    await page.click('#btnEnhance');
    await page.waitForFunction(() => !document.querySelector('#btnStop').hidden && /[1-9]\d?%/.test(document.querySelector('#statusText').textContent), null, { timeout: 60000 });
    const began = Date.now();
    try { await page.click('#btnStop'); } catch (e) {
      const state = await Promise.race([page.evaluate(() => JSON.stringify([window.pause, document.querySelector('#statusText').textContent, document.querySelector('#btnStop').hidden])), new Promise((r) => setTimeout(r, 90000, 'no answer from the page'))]);
      throw new Error(`Stop could not be pressed: ${state} after ${Date.now() - began} ms\n${e.message}`);
    }
    await v.ready(60000);
    assert.equal(await page.isDisabled('#btnUndo'), true, 'stopping changes nothing');
    const pause = await page.evaluate(() => window.pause), took = Date.now() - began;
    console.log(`     ${await page.evaluate(() => navigator.hardwareConcurrency)} cores, longest pause ${pause.ms} ms (${pause.at}), Stop worked in ${took} ms`);
    assert.ok(took < 8000, `Stop took ${took} ms`);
    assert.ok(pause.ms < 2500, `the page froze for ${pause.ms} ms at: ${pause.at}`);
    assert.deepEqual(v.problems, []);
    await v.browser.close(); s.stop();
  },
  async 'connection cut in the middle, then no internet at all'() {
    const s = await serve('--kbps=40000'), v = await visit(s, { ...PHONE, locale: 'ar-IQ' }), { page, context } = v;
    await page.click('[data-sample=vase]');
    await page.waitForFunction(() => /(1[5-9]|2\d)/.test(document.querySelector('#statusText').textContent), null, { timeout: 60000 });
    await context.setOffline(true);
    await page.waitForFunction(() => document.querySelector('#statusText').textContent.includes('انقطع'), null, { timeout: 40000 });
    await page.waitForTimeout(6000);
    const had = v.requests.filter((r) => /\/models\/.*\.\d\d/.test(r.url())).length;
    await context.setOffline(false);
    await v.ready();
    const urls = v.requests.map((r) => r.url()).filter((u) => /\/models\/.*\.\d\d/.test(u));
    const firstEleven = urls.slice(0, 3);
    for (const u of firstEleven) assert.equal(urls.filter((x) => x === u).length, 1, 'finished parts are not downloaded twice');
    assert.ok(had >= 3);
    // Same browser, no internet: open the page again and cut another photo.
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    s.stop();
    await context.setOffline(true);
    page.on('dialog', (d) => d.accept());
    await page.reload();
    await page.click('[data-sample=dog]');
    await v.ready();
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    assert.deepEqual(v.problems, []);
    await v.browser.close();
  },
  async 'nothing leaves the device'() {
    const s = await serve(), v = await visit(s), { page } = v;
    await v.pick(path.join(samples, 'bird.jpg'));
    await v.ready();
    await v.save('png', 'full');
    for (const r of v.requests) {
      assert.ok(r.url().startsWith(s.url) || /^(blob|data):/.test(r.url()), r.url());
      assert.equal(r.method(), 'GET');
      assert.equal(r.postData(), null);
    }
    const blocked = await page.evaluate(() => fetch('https://example.com/', { mode: 'no-cors' }).then(() => 'sent', () => 'blocked'));
    assert.equal(blocked, 'blocked', 'the page itself forbids other sites');
    await v.browser.close(); s.stop();
  },
  async 'a simple host with no special headers'() {
    const s = await serve('--no-headers'), v = await visit(s), { page } = v;
    await page.waitForFunction(() => crossOriginIsolated, null, { timeout: 15000 });
    await page.waitForLoadState();
    await page.click('[data-sample=dog]');
    await v.ready();
    assert.deepEqual(v.problems, []);
    await v.browser.close(); s.stop();
  },
  async 'after the page closed by itself in the middle of work'() {
    const s = await serve();
    for (const [vendor, work, name, light] of [['Apple Computer, Inc.', 'cut', 'one core', '1'], ['Apple Computer, Inc.', 'enhance', 'one core', null], ['Google Inc.', 'cut', '', '1']].slice(0, ENGINE === 'webkit' ? 2 : 3)) {
      const v = await visit(s), { page } = v;
      await page.addInitScript(([maker, op]) => {
        Object.defineProperty(Navigator.prototype, 'vendor', { get: () => maker });
        const Real = Worker;
        window.Worker = class extends Real { constructor(url, o) { super(url, o); window.aiName = o.name; } };
        if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); localStorage.setItem('working', op); }
      }, [vendor, work]);
      await page.reload();
      assert.equal(await page.isVisible('#toast'), work === 'cut', 'says that it is lighter now');
      await v.pick(path.join(samples, 'dog.jpg'));
      await page.waitForFunction(() => localStorage.getItem('working') === 'cut');
      await v.ready();
      assert.deepEqual(await page.evaluate(() => [window.aiName, localStorage.getItem('light'), localStorage.getItem('working')]), [name, light, null], `${vendor} ${work}`);
      const r = await v.look(await v.save('png', 'full'), [[0.7, 0.42], [0.06, 0.06]]);
      assert.deepEqual(r.px.map((p) => p[3]), [255, 0], 'the photo is still cut well');
      assert.deepEqual(v.problems, []);
      await v.browser.close();
    }
    s.stop();
  },
  async 'damaged download, broken photo, odd photos'() {
    const s = await serve('--damage=models/cut/part.03'), v = await visit(s), { page } = v;
    const broken = path.join(tmp, 'broken.jpg');
    fs.writeFileSync(broken, 'this is not a photo');
    await v.pick(broken);
    await page.waitForSelector('#toast:not([hidden])');
    assert.match(await page.textContent('#toast'), /broken\.jpg/);
    assert.equal(await page.isVisible('#home'), true);
    // A see-through PNG, a sideways phone photo and a 1 pixel picture.
    const made = await page.evaluate(async () => {
      const c = new OffscreenCanvas(500, 300), x = c.getContext('2d');
      x.fillStyle = '#c22'; x.beginPath(); x.arc(250, 150, 100, 0, 7); x.fill();
      const png = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
      x.fillStyle = '#cde'; x.fillRect(0, 0, 500, 300); x.fillStyle = '#832'; x.fillRect(150, 60, 200, 200);
      const jpg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer());
      const exif = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
      const one = new Uint8Array(await (await new OffscreenCanvas(1, 1).convertToBlob().catch(() => { const o = new OffscreenCanvas(1, 1); o.getContext('2d').fillRect(0, 0, 1, 1); return o.convertToBlob(); })).arrayBuffer());
      return [[...png], [...jpg.slice(0, 2), ...exif, ...jpg.slice(2)], [...one]];
    });
    const files = ['see-through.png', 'sideways.jpg', 'one.png'].map((n, i) => { const f = path.join(tmp, n); fs.writeFileSync(f, Buffer.from(made[i])); return f; });
    await v.pick(files[0]);
    await v.ready();
    assert.deepEqual(s.said, ['damaged'], 'the damaged part was served');
    let r = await v.look(await v.save('png', 'full'), [[0.5, 0.5], [0.02, 0.02]]);
    assert.deepEqual(r.px.map((p) => p[3]), [255, 0]);
    assert.ok(r.px[0][0] > 180 && r.px[0][1] < 60);
    await page.click('#btnHome');
    await v.pick(files[1]);
    await v.ready();
    r = await v.look(await v.save('png', 'full'));
    assert.deepEqual([r.w, r.h], [300, 500], 'turned the right way up');
    await page.click('#btnHome');
    await v.pick(files[2]);
    await page.waitForTimeout(300);
    await v.ready();
    assert.deepEqual(v.problems, []);
    await v.browser.close(); s.stop();
  },
  async 'many photos at once'() {
    const s = await serve(), v = await visit(s, { locale: 'pt-BR' }), { page } = v;
    const broken = path.join(tmp, 'broken2.jpg');
    fs.writeFileSync(broken, 'no');
    await v.pick([path.join(samples, 'dog.jpg'), broken, path.join(samples, 'vase.jpg'), path.join(samples, 'dog.jpg')]);
    await page.waitForFunction(() => [...document.querySelectorAll('.card')].filter((c) => c.className.trim() === 'card').length === 3, null, { timeout: 100000 });
    await page.click('.card:nth-child(1) button');
    await v.ready();
    await page.click('[data-value="#FFFFFF"]');
    await page.click('#btnAll');
    const f = await v.save('jpeg', 'small');
    const z = fs.readFileSync(f);
    const names = [...z.toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}([\w.-]+?\.jpg)/g)].map((m) => m[1]);
    assert.deepEqual(names, ['dog-H-RemoverPhoto.jpg', 'vase-H-RemoverPhoto.jpg', 'dog-H-RemoverPhoto-2.jpg']);
    assert.deepEqual(v.problems, []);
    await v.browser.close(); s.stop();
  },
  async 'every language fits a small phone'() {
    const s = await serve();
    const only = process.env.LANGS?.split(',');
    for (const [locale, dir] of [['ar', 'rtl'], ['en', 'ltr'], ['hi', 'ltr'], ['id', 'ltr'], ['pt', 'ltr']]) {
      if (only && !only.includes(locale)) continue;
      const v = await visit(s, { ...PHONE, locale }), { page } = v;
      assert.equal(await page.evaluate(() => document.documentElement.dir), dir);
      const check = async (where) => {
        const wrong = await page.evaluate(() => {
          const out = [];
          if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}`);
          for (const e of document.querySelectorAll('button, h1, h2, p, summary, label, select')) {
            if (!e.offsetParent || e.classList.contains('sr')) continue;
            const b = e.getBoundingClientRect();
            if (!e.closest('.frames') && (b.left < -1 || b.right > innerWidth + 1)) out.push(`outside: ${e.textContent.trim().slice(0, 40)}`);
            if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline') out.push(`cut: ${e.textContent.trim().slice(0, 40)}`);
            const low = Math.max(0, ...[...e.children].filter((c) => !c.classList.contains('sr') && getComputedStyle(c).position !== 'absolute').map((c) => c.getBoundingClientRect().bottom));
            if (e.tagName === 'BUTTON' && low > b.bottom + 1) out.push(`spills out: ${e.textContent.trim().slice(0, 40)}`);
            if (e.tagName === 'BUTTON' && !(e.getAttribute('aria-label') || e.textContent.trim() || e.querySelector('img[alt]:not([alt=""])'))) out.push(`no name: ${e.id}`);
            if (e.tagName === 'BUTTON' && Math.min(b.width, b.height) < 43) out.push(`small target: ${e.id || e.textContent.trim()} ${b.width | 0}x${b.height | 0}`);
          }
          return out;
        });
        assert.deepEqual(wrong, [], `${locale} ${where}`);
      };
      await check('home');
      await v.pick(path.join(samples, 'dog-s.jpg'), '#pickErase');
      await page.waitForTimeout(300);
      await check('erase');
      await page.click('[data-tab=enhance]'); await check('enhance');
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `lang-${locale}.png`) });
      await page.click('[data-tab=bg]');
      await v.ready();
      for (const tab of ['bg', 'edges', 'size']) { await page.click(`[data-tab=${tab}]`); await check(tab); }
      await page.click('[data-frame=square]'); await page.waitForTimeout(150); await check('size, square');
      await page.click('#btnDownload'); await check('save');
      assert.deepEqual(v.problems, []);
      await v.browser.close();
    }
    s.stop();
  },
};

const wanted = process.argv.slice(2);
let failed = 0;
for (const [name, run] of Object.entries(parts)) {
  if (wanted.length && !wanted.some((w) => name.includes(w))) continue;
  for (let turn = 0; turn < (Number(process.env.REPEAT) || 1); turn++) {
    const t = Date.now();
    try { await run(); console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(0)} s)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.stack || e).slice(0, 900)}`); }
  }
}
process.exit(failed ? 1 : 0);
