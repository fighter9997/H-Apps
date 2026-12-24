// Temporary, third look: does priority explain the late answers, and where does the attach get stuck?
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execSync } from 'node:child_process';
const R = createRequire(path.resolve('H-RemoverPhoto/package.json'));
const { _electron: electron } = R('@playwright/test');
const APP = path.resolve('H-RemoverPhoto'), exe = 'C:\\برامج تجربة\\H\\H! RemoverPhoto.exe', LOG = process.env.PROBE_LOG, prio = process.argv[2];
const seen = () => fs.readFileSync(LOG, 'utf8');
const get = async (u) => { const t = Date.now(); try { const r = await fetch(u, { signal: AbortSignal.timeout(5000) }); return `${r.status} in ${Date.now() - t}`; } catch (e) { return `${e.name} ${e.cause?.code || ''} in ${Date.now() - t}`; } };
for (let i = 0; i < 9; i++) {
  const row = { prio, i }, from = seen().length, t0 = Date.now(); let app;
  const look = setTimeout(async () => {
    const s = seen().slice(from), a = [...s.matchAll(/listening on ws:\/\/([\d.]+:\d+)/g)].map((m) => m[1]);
    console.log('STUCK ' + JSON.stringify({ i, ports: a, node: a[0] && await get(`http://${a[0]}/json/version`), chrome: a[1] && await get(`http://${a[1]}/json/version`), log: s.replace(/\s+/g, ' ').slice(-1500) }));
  }, 15000);
  try {
    app = await electron.launch({ executablePath: exe, args: ['--lang=ar', '--disable-gpu', '--disable-gpu-compositing'], timeout: 40000 });
    row.launch = Date.now() - t0; clearTimeout(look); const page = await app.firstWindow(); await page.waitForSelector('body[data-ready="1"]'); row.ready = Date.now() - t0;
    if (i % 4 === 0) {
      const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pickEnhance')]); await c.setFiles(path.join(APP, 'test/photos/bird.jpg'));
      await page.waitForSelector('#enhanceSize button'); await page.waitForTimeout(1500); await page.click('#btnEnhance');
      const a = [], end = Date.now() + 25000; while (Date.now() < end) { const t = Date.now(); await app.evaluate(() => 1); a.push(Date.now() - t); await new Promise((r) => setTimeout(r, 200)); }
      row.main = Math.max(...a); const t = Date.now(); await page.click('#btnStop', { timeout: 60000 }); row.stopClick = Date.now() - t;
      row.top = execSync('powershell -NoProfile -Command "Get-Process | Sort-Object CPU -Descending | Select-Object -First 5 Name,CPU,PriorityClass,ProcessorAffinity | Format-Table -HideTableHeaders | Out-String"').toString().replace(/\s+/g, ' ');
    }
  } catch (e) { row.error = String(e.message).slice(0, 200); row.after = Date.now() - t0; }
  clearTimeout(look); console.log('ROW ' + JSON.stringify(row));
  try { execSync('taskkill /F /IM "H! RemoverPhoto.exe"', { stdio: 'ignore' }); } catch {}
  await new Promise((r) => setTimeout(r, 1500));
}
process.exit(0);
