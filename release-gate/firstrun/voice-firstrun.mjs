// H! Voice first run, driven through the real window with tauri-driver
// (WebDriver), like a person: the window opens, they press "Download" on the
// smallest model, the line is slow, and (when H_NET_CUT is set) it is cut in
// the middle for H_NET_CUT_S seconds. Passes only if the model ends up
// installed, the window never sits at the same number for 3 minutes without
// a message, and every message is in plain words.
// usage: node voice-firstrun.mjs REPORT.json     (tauri-driver on :4444, H_VOICE_APP = the installed app)
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const D = 'http://127.0.0.1:4444';
const out = process.argv[2] || 'voice-firstrun.json';
const CUT_S = Number(process.env.H_NET_CUT_S || 240);
const ID = process.env.H_VOICE_MODEL || 'base';
const LIMIT_MIN = Number(process.env.H_FIRSTRUN_JOB_MIN || 40);
// Reload the window at this share of the download (0 = never), as F5 or a WebView2 restart would.
const RELOAD_AT = Number(process.env.H_RELOAD_AT ?? 10);
const CODE_ERROR = /error sending request|reqwest|hyper|tcp|os error|decoding|status code|\bat .*\.rs/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function wd(method, path, body) {
  const r = await fetch(D + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (j.value && j.value.error) throw new Error(`${path}: ${j.value.error} ${j.value.message}`);
  return j.value;
}
const SHELL = process.platform === 'win32' ? 'pwsh.exe' : '/bin/bash';
const hook = (name) => { if (process.env[name]) execSync(process.env[name], { stdio: 'inherit', shell: SHELL }); };

const report = { app: 'H! Voice', model: ID, steps: [], problems: [], messages: [] };
let sid;
let cut = null;
let restored = false;
let reloaded = false;
try {
  for (let i = 0; i < 60; i++) { try { await wd('GET', '/status'); break; } catch { await sleep(1000); } }
  const t0 = Date.now();
  const s = await wd('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: process.env.H_VOICE_APP } } } });
  sid = s.sessionId;
  const run = (script, args = []) => wd('POST', `/session/${sid}/execute/sync`, { script, args });
  // Find the main window (the other one is the small speaking overlay).
  for (let i = 0; i < 30; i++) {
    let found = false;
    for (const h of await wd('GET', `/session/${sid}/window/handles`)) {
      await wd('POST', `/session/${sid}/window`, { handle: h });
      if (await run(`return !!document.getElementById('btn-${ID}')`)) { found = true; break; }
    }
    if (found) break;
    await sleep(1000);
  }
  report.readyMs = Date.now() - t0;
  const body = await run('return document.body.innerText.trim()');
  const text = body.length;
  log(`window ready after ${report.readyMs} ms, ${text} characters of text`);
  if (text < 20) report.problems.push('the window looks empty');
  if (/not managed|must call|panicked|undefined/i.test(body)) report.problems.push(`the window shows an internal error: "${body.slice(0, 160)}"`);
  if (!(await run(`return !!document.getElementById('btn-${ID}')`))) throw new Error('the model list never appeared');
  // A real screenshot of the screen, counted for colours (blank = one or two).
  if (process.env.H_SCREEN_COLOURS) {
    // One grab of the X screen can come back black while the screen is fine (seen once,
    // with the recording showing the window drawn). A blank window stays blank, so look
    // three times over three seconds and call it blank only if every look is.
    const looks = [];
    for (let i = 0; i < 3; i++) {
      looks.push(Number(execSync(process.env.H_SCREEN_COLOURS, { shell: SHELL }).toString().trim()));
      if (looks.at(-1) >= 4) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    const n = Math.max(...looks);
    report.screenColours = n;
    log(`colours on screen: ${looks.join(', ')}`);
    if (!(n >= 4)) report.problems.push(`the screen looks blank (${looks.join(', ')} colours in ${looks.length} looks)`);
  }
  const read = () => run(`const b=document.getElementById('btn-${ID}'), p=document.querySelector('#prog-${ID} div'), m=document.getElementById('msg-${ID}');
    return { btn: b ? b.textContent.trim() : '', width: p ? parseFloat(p.style.width) || 0 : 0, msg: m ? m.textContent.trim() : '' };`);
  const click = () => run(`document.getElementById('btn-${ID}').click(); return true;`);
  await click();
  let last = '';
  let lastChange = Date.now();
  let best = 0;
  let tries = 1;
  const deadline = Date.now() + LIMIT_MIN * 60000;
  for (;;) {
    const st = await read();
    const key = JSON.stringify(st);
    if (key !== last) { last = key; lastChange = Date.now(); report.steps.push({ t: Math.round((Date.now() - t0) / 1000), ...st }); log(st.btn, `${st.width}%`, st.msg); }
    if (st.msg && !report.messages.includes(st.msg)) report.messages.push(st.msg);
    if (/^(حذف|Remove)$/.test(st.btn)) { log('installed'); break; }
    if (st.width > best) best = st.width;
    if (RELOAD_AT > 0 && !reloaded && st.width >= RELOAD_AT && st.width < 100) {
      reloaded = true;
      log(`reloading the window at ${st.width}%`);
      await run('setTimeout(() => location.reload(), 50); return true;');
      await sleep(3000);
      let after = null;
      for (let i = 0; i < 30; i++) {
        try { after = await read(); } catch { after = null; }
        if (after && /^(إلغاء|Cancel)$/.test(after.btn)) break;
        await sleep(500);
      }
      log('after reload:', after && after.btn, after && `${after.width}%`);
      if (!after || !/^(إلغاء|Cancel)$/.test(after.btn)) report.problems.push(`after reloading the window mid-download, it no longer showed the download (button "${after && after.btn}")`);
      // One download at a time: the other models' Download buttons stay off.
      const others = await run(`return [...document.querySelectorAll('[id^="btn-"]')].filter((b) => b.id !== 'btn-${ID}' && /^(تنزيل|Download)$/.test(b.textContent.trim())).map((b) => b.disabled)`);
      if (others.some((d) => !d)) report.problems.push('another model could be downloaded at the same time');
      report.reload = { at: st.width, after };
      lastChange = Date.now();
      continue;
    }
    if (!cut && process.env.H_NET_CUT && st.width >= 20) { hook('H_NET_CUT'); cut = Date.now(); log(`network cut at ${st.width}%`); }
    if (cut && !restored && Date.now() - cut > CUT_S * 1000) { hook('H_NET_RESTORE'); restored = true; lastChange = Date.now(); log('network back'); }
    // Stopped with a message and the button says Download again: a person presses it again.
    if (/^(تنزيل|Download)$/.test(st.btn) && st.msg) {
      if (tries >= 3) { report.problems.push(`gave up after ${tries} tries: ${st.msg}`); break; }
      if (cut && !restored) { await sleep(Math.max(0, CUT_S * 1000 - (Date.now() - cut))); hook('H_NET_RESTORE'); restored = true; log('network back'); }
      tries += 1; log(`pressing Download again (try ${tries})`);
      await click(); lastChange = Date.now();
    }
    if (Date.now() - lastChange > 3 * 60000) { report.problems.push(`the window sat at ${st.width}% ("${st.msg}") for 3 minutes with nothing new`); break; }
    if (Date.now() > deadline) { report.problems.push(`not done in ${LIMIT_MIN} minutes (at ${st.width}%)`); break; }
    await sleep(1000);
  }
  report.tries = tries;
  for (const m of report.messages) if (CODE_ERROR.test(m)) report.problems.push(`a code error was shown to the user: "${m}"`);
} catch (e) {
  report.problems.push(`test error: ${e.message}`);
} finally {
  if (cut && !restored) hook('H_NET_RESTORE');
  if (sid) await wd('DELETE', `/session/${sid}`).catch(() => {});
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  log('problems:', report.problems.length ? report.problems.join(' | ') : 'none');
  process.exit(report.problems.length ? 1 : 0);
}
