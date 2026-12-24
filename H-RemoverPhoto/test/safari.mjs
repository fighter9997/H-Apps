// The app in the real Safari of this Mac, like a new user each time:
// sudo safaridriver --enable && node test/safari.mjs [times] [photo]
// With "photo" each visit cuts two photos and skips the slower sharpening.
// Safari's own driver is used, because Playwright brings an engine of its own.
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const top = path.join(import.meta.dirname, '..');
const times = Number(process.argv[2] || 3);
const short = process.argv[3] === 'photo';
const start = (cmd, args) => spawn(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] });
const site = start(process.execPath, [path.join(top, 'tools/serve.mjs'), 0]);
const home = await new Promise((r) => site.stdout.once('data', (d) => r(String(d).trim())));
const driver = start('safaridriver', ['-p', '4445']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(2000);
console.log('Safari', execFileSync('defaults', ['read', '/Applications/Safari.app/Contents/Info', 'CFBundleShortVersionString']).toString().trim());

const ask = async (method, url, body) => {
  const r = await fetch('http://127.0.0.1:4445' + url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`.slice(0, 300));
  return value;
};
let failed = 0;
for (let n = 1; n <= times; n++) {
  // A busy Mac may need a second try to open Safari.
  const open = () => ask('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  const { sessionId } = await open().catch(() => sleep(5000).then(open));
  const s = `/session/${sessionId}`, began = Date.now(), took = [];
  let at = 'open';
  const js = (script, ...args) => ask('POST', `${s}/execute/sync`, { script, args });
  const until = async (script, limit = 90000) => {
    for (const end = Date.now() + limit; Date.now() < end; await sleep(250)) {
      if (at !== 'open' && !await js('return window.stillHere')) throw new Error('the page closed and opened again by itself');
      if (await js(`return ${script}`)) return;
    }
    throw new Error(`waited ${limit / 1000} s, status: ${await js("return document.querySelector('#statusText').textContent")}`);
  };
  const press = async (css) => { const el = await ask('POST', `${s}/element`, { using: 'css selector', value: css }); await ask('POST', `${s}/element/${Object.values(el)[0]}/click`, {}); };
  const ready = "(() => { const d = document.querySelector('#btnDownload'); return !d.hidden && !d.disabled && document.querySelector('#status').hidden; })()";
  const step = async (name, go) => { at = name; const t = Date.now(); await go(); took.push(`${name} ${((Date.now() - t) / 1000).toFixed(1)}`); };
  try {
    await ask('POST', `${s}/window/rect`, { width: 1280, height: 800 });
    await ask('POST', `${s}/url`, { url: home });
    await until("document.readyState === 'complete' && !!document.querySelector('[data-sample=dog]')", 20000);
    // The first visit may load once more by itself to unlock the processor's cores.
    await sleep(4000);
    await js('window.stillHere = true');
    await step('first photo', async () => { await press('[data-sample=dog]'); await until(ready); });
    if (!short) await step('sharpen', async () => { await press('[data-tab=enhance]'); await press('#btnEnhance'); await sleep(300); await until(ready, 300000); });
    await step('second photo', async () => { await js("window.confirm = () => true"); await press('#btnHome'); await press('[data-sample=horse]'); await until(ready); });
    console.log(`ok   ${n}: ${took.join(', ')} s; threads allowed ${await js('return crossOriginIsolated')}, cores ${await js('return navigator.hardwareConcurrency')}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${n} at "${at}" after ${((Date.now() - began) / 1000).toFixed(0)} s (${took.join(', ')}): ${e.message}`);
  }
  await ask('DELETE', s).catch(() => {});
}
driver.kill(); site.kill();
console.log(`${times - failed} of ${times} passed`);
process.exit(failed ? 1 : 0);
