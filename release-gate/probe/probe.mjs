// Temporary: why the installed app answers late on Windows. Heartbeats are written by the app's own main process.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execSync } from 'node:child_process';
const R = createRequire(path.resolve('H-RemoverPhoto/package.json'));
const { _electron: electron } = R('@playwright/test');
const APP = path.resolve('H-RemoverPhoto');
const G = ['--disable-gpu', '--disable-gpu-compositing'];
const plain = 'C:\\plain\\H\\H! RemoverPhoto.exe', arabic = 'C:\\برامج تجربة\\H\\H! RemoverPhoto.exe';
const runs = [['arabic default', arabic, 0, G], ['plain default', plain, 0, G], ['source default', null, 0, G], ['arabic temp', arabic, 1, G], ['plain temp', plain, 1, G], ['arabic default', arabic, 0, []], ['arabic default', arabic, 0, G], ['source default', null, 0, G]];
const lim = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error('late')), ms))]);
for (const [name, exe, temp, args] of runs) {
  const beat = path.join(process.env.RUNNER_TEMP, `beat-${Math.random().toString(36).slice(2)}.txt`);
  const env = { ...process.env, H_BEAT: beat }; if (temp) env.H_REMOVERPHOTO_USER_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'p'));
  const t0 = Date.now(); let app; const row = { name, args: args.length };
  const beats = () => { try { const l = fs.readFileSync(beat, 'utf8').trim().split('\n').map((x) => x.split(' ').map(Number)); const g = l.map((x, i) => (i ? x[0] - l[i - 1][0] : x[0] - t0)); return { n: l.length, first: l[0][0] - t0, maxGap: Math.max(...g.slice(1)), late: l.map((x, i) => [x[0] - t0, g[i]]).filter((x, i) => i && x[1] > 1000).slice(0, 12) }; } catch (e) { return String(e.code); } };
  try {
    app = await electron.launch({ executablePath: exe || undefined, args: [...(exe ? [] : [APP]), '--lang=ar', ...args], env, timeout: 40000 });
    row.launch = Date.now() - t0; const page = await app.firstWindow(); await page.waitForSelector('body[data-ready="1"]'); row.ready = Date.now() - t0;
    const watch = async (sec) => { const a = []; const end = Date.now() + sec * 1000; while (Date.now() < end) { const t = Date.now(); try { await lim(app.evaluate(() => 1), 30000); } catch { a.push(30000); break; } a.push(Date.now() - t); await new Promise((r) => setTimeout(r, 200)); } return { max: Math.max(...a), n: a.length }; };
    row.home = await watch(6);
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pickEnhance')]); await c.setFiles(path.join(APP, 'test/photos/bird.jpg'));
    await page.waitForSelector('#enhanceSize button'); await page.waitForTimeout(1500); await page.click('#btnEnhance'); row.work = await watch(25);
    const t = Date.now(); await page.click('#btnStop', { timeout: 40000 }); row.stopClick = Date.now() - t;
  } catch (e) { row.error = String(e.message).split('\n')[0]; row.after = Date.now() - t0; }
  row.beats = beats();
  console.log('ROW ' + JSON.stringify(row));
  try { row.top = execSync('powershell -NoProfile -Command "Get-Process | Sort-Object CPU -Descending | Select-Object -First 6 Name,CPU,PriorityClass | Format-Table -HideTableHeaders | Out-String"').toString().replace(/\s+/g, ' '); console.log('TOP ' + row.top); } catch {}
  try { execSync('taskkill /F /IM electron.exe', { stdio: 'ignore' }); } catch {} try { execSync('taskkill /F /IM "H! RemoverPhoto.exe"', { stdio: 'ignore' }); } catch {}
  await new Promise((r) => setTimeout(r, 1500));
}
process.exit(0);
