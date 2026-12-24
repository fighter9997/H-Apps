import fs from 'node:fs'; import { spawn } from 'node:child_process';
const start = (cmd, args) => spawn(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] });
const site = start(process.execPath, ['tools/serve.mjs', 0]);
const home = await new Promise((r) => site.stdout.once('data', (d) => r(String(d).trim())));
site.stdout.on('data', (d) => console.log('SITE', String(d).trim().slice(0, 200)));
const driver = start('safaridriver', ['-p', '4445']); const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); await sleep(2000);
const ask = async (m, u, b) => { const r = await fetch('http://127.0.0.1:4445' + u, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); const { value } = await r.json(); if (value?.error) throw new Error(`${value.error}: ${value.message}`.slice(0, 300)); return value; };
for (const how of ['press', 'script']) {
  const { sessionId } = await ask('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } }); const s = `/session/${sessionId}`;
  const js = (script, ...args) => ask('POST', `${s}/execute/sync`, { script, args });
  const shot = async (n) => fs.writeFileSync(`/tmp/shots/${how}-${n}.png`, Buffer.from(await ask('GET', `${s}/screenshot`), 'base64'));
  await ask('POST', `${s}/window/rect`, { width: 1280, height: 800 });
  await ask('POST', `${s}/url`, { url: home }); await sleep(4000);
  await js(`window.errs = []; addEventListener('error', (e) => errs.push('E ' + e.message)); addEventListener('unhandledrejection', (e) => errs.push('R ' + e.reason)); addEventListener('click', (e) => errs.push('click on ' + e.target.outerHTML.slice(0, 80)), true); window.mark = 1;`);
  await shot(0);
  if (how === 'press') { const el = await ask('POST', `${s}/element`, { using: 'css selector', value: '[data-sample=dog]' }); await ask('POST', `${s}/element/${Object.values(el)[0]}/click`, {}); }
  else await js(`document.querySelector('[data-sample=dog]').click()`);
  for (let n = 1; n <= 12; n++) {
    await sleep(3000);
    console.log('SEE', how, n * 3, JSON.stringify(await js(`const h = (q) => document.querySelector(q)?.hidden; return { mark: window.mark, url: location.href, iso: window.crossOriginIsolated, sw: !!navigator.serviceWorker, download: h('#btnDownload'), off: document.querySelector('#btnDownload').disabled, status: h('#status'), text: document.querySelector('#statusText').textContent, toast: h('#toast') ? '' : document.querySelector('#toast').textContent, vis: document.visibilityState, errs: window.errs, models: performance.getEntriesByType('resource').length };`)));
    if (n % 4 === 1) await shot(n);
  }
  await ask('DELETE', s).catch(() => {});
}
driver.kill(); process.exit();
