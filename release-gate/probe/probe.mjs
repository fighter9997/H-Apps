// Temporary: why the main process answers late on Windows without a graphics card.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const R = createRequire(path.resolve('H-RemoverPhoto/package.json'));
const { _electron: electron } = R('@playwright/test');
const APP = path.resolve('H-RemoverPhoto'), MAIN = path.join(APP, 'src/main/main.js'), src = fs.readFileSync(MAIN, 'utf8');
const swap = (a, b) => (s) => { if (!s.includes(a)) throw new Error('missing ' + a); return s.replace(a, b); };
const noOverlay = swap("titleBarStyle: 'hidden',", ''), noOv2 = swap("{ titleBarOverlay: { color: '#00000000', symbolColor: '#B7B1A6', height: 39 } }", '{}');
const V = {
  base: [(s) => s], solid: [swap("color: '#00000000'", "color: '#0B0C10'")], hiddenOnly: [noOv2], plainFrame: [noOverlay, noOv2],
  noWebRequest: [swap('page.session.webRequest.onBeforeRequest(', '(()=>{})(')], shownAtOnce: [swap('show: false,', 'show: true,')],
};
const G = ['--disable-gpu', '--disable-gpu-compositing'];
const runs = [['base', G], ['base', []], ['solid', G], ['hiddenOnly', G], ['plainFrame', G], ['noWebRequest', G], ['shownAtOnce', G], ['base', ['--disable-gpu']], ['base', G]];
const lim = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error('late')), ms))]);
for (const [name, args] of runs) {
  let s = src; for (const f of V[name]) s = f(s); fs.writeFileSync(MAIN, s);
  const env = { ...process.env, H_REMOVERPHOTO_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'p')) };
  const t0 = Date.now(); let app; const row = { name, args: args.join(' ') };
  try {
    app = await electron.launch({ args: [APP, '--lang=ar', ...args], env, timeout: 45000 });
    row.launch = Date.now() - t0; const page = await app.firstWindow(); await page.waitForSelector('body[data-ready="1"]'); row.ready = Date.now() - t0;
    const watch = async (sec) => { const a = []; const end = Date.now() + sec * 1000; while (Date.now() < end) { const t = Date.now(); try { await lim(app.evaluate(() => 1), 30000); } catch { a.push(30000); break; } a.push(Date.now() - t); await new Promise((r) => setTimeout(r, 200)); } return { max: Math.max(...a), n: a.length }; };
    const cpu = () => app.evaluate(({ app: x }) => x.getAppMetrics().map((m) => `${m.type}:${Math.round(m.cpu.percentCPUUsage)}`).join(' '));
    await cpu(); row.home = await watch(8); row.homeCpu = await cpu();
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pickEnhance')]); await c.setFiles(path.join(APP, 'test/photos/bird.jpg'));
    await page.waitForSelector('#enhanceSize button'); await page.waitForTimeout(1500); await page.click('#btnEnhance'); await cpu(); row.work = await watch(20); row.workCpu = await cpu();
  } catch (e) { row.error = String(e.message).split('\n')[0]; row.after = Date.now() - t0; }
  console.log(JSON.stringify(row));
  if (app) { const p = app.process(); await lim(app.evaluate(({ app: a }) => a.exit(0)), 3000).catch(() => {}); try { p.kill(); } catch {} }
  else if (process.platform === 'win32') { try { (await import('node:child_process')).execSync('taskkill /F /IM electron.exe', { stdio: 'ignore' }); } catch {} }
  await new Promise((r) => setTimeout(r, 1500));
}
fs.writeFileSync(MAIN, src); process.exit(0);
