// Starts the real app and does what a person does in it. Used by every test here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

export const APP = path.join(import.meta.dirname, '..', '..');
const photos = path.join(APP, 'test', 'photos');
/** A folder with Arabic names and spaces, like on the user's own computer. */
export function folder(name = 'صور العيد') {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `${name} `));
}
export function photo(to, name, as = name) {
  const f = path.join(to, as);
  fs.copyFileSync(path.join(photos, name), f);
  return f;
}

/** H_REMOVERPHOTO_EXECUTABLE runs the same checks against the installed app. */
export async function launch({ lang = 'en', args = [], profile = folder('ملف المستخدم'), size, timeout = 60000 } = {}) {
  const exe = process.env.H_REMOVERPHOTO_EXECUTABLE;
  args = [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--lang=${lang}`, ...args];
  const env = { ...process.env };
  // Every person's Linux names its files in UTF-8; a bare test machine may not say so.
  if (process.platform === 'linux' && !/utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || '')) env.LC_ALL = 'C.UTF-8';
  delete env.H_REMOVERPHOTO_USER_DATA;
  if (profile) env.H_REMOVERPHOTO_USER_DATA = profile;
  // On Windows about one start in ten the test tool connects to the app and then never goes on, while the
  // app's own window is open and both of its debug ports answer. That is the tool: it says so and starts again.
  let app, began, attachRetries = 0;
  for (;;) {
    began = Date.now();
    try { app = await electron.launch({ args: exe ? args : [APP, ...args], executablePath: exe || undefined, env, timeout: 30000 }); break; } catch (e) {
      if (!/Timeout/.test(e.message) || !/DevTools listening[\s\S]*<ws connected>/.test(e.message) || ++attachRetries > 3) throw e;
      console.log(`the test tool did not finish connecting (time ${attachRetries}); the app had started`);
    }
  }
  const page = await app.firstWindow({ timeout });
  const windowMs = Date.now() - began, problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e.stack || e)));
  await page.waitForSelector('body[data-ready="1"]', { timeout });
  const readyMs = Date.now() - began;
  if (size) await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(...s), size);

  const me = {
    app, page, problems, windowMs, readyMs, attachRetries, profile,
    /** The photo on screen is finished: nothing works on it any more. */
    ready: (ms = 120000) => page.waitForFunction(() => !document.querySelector('#btnSave').disabled && document.querySelector('#status').hidden, null, { timeout: ms }),
    allReady: (n, ms = 240000) => expect.poll(() => page.evaluate(() => document.querySelectorAll('.tile:not(.wait)').length), { timeout: ms }).toBe(n),
    async pick(files, button = '#pick') {
      const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]);
      await c.setFiles(files);
    },
    /** Saves the photo on screen to `file` through the app's own steps. */
    async save(file, { format, res } = {}) {
      await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async (_w, o) => { globalThis.asked = o; return { canceled: false, filePath: f }; }; }, file);
      await page.click('#btnSave');
      if (format) await page.click(`[data-format=${format}]`);
      if (res) await page.click(`[data-res=${res}]`);
      await page.click('#btnWhere');
      await expect(page.locator('#dlgSave')).toBeHidden({ timeout: 60000 });
      return file;
    },
    async chooseFolder(dir) {
      await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);
    },
    /** Decodes a saved picture and reads some places in it (0 to 1). */
    look: (file, points = []) => page.evaluate(async ([b64, pts]) => {
      const b = await createImageBitmap(new Blob([Uint8Array.fromBase64(b64)]));
      const c = new OffscreenCanvas(b.width, b.height), x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(b, 0, 0);
      return { w: b.width, h: b.height, px: pts.map(([u, v]) => [...x.getImageData(Math.floor(u * (b.width - 1)), Math.floor(v * (b.height - 1)), 1, 1).data]) };
    }, [fs.readFileSync(file).toString('base64'), points]),
    /** Where a place in a w×h photo is on screen, at the size that fits. */
    spot: async (u, v, w, h) => {
      const b = await page.locator('#view').boundingBox();
      const k = Math.min((b.width - 56) / w, (b.height - 78) / h);
      return [b.x + b.width / 2 + (u - 0.5) * w * k, b.y + 54 + (b.height - 78) / 2 + (v - 0.5) * h * k];
    },
    async rub(from, to, steps = 12) {
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps });
      await page.mouse.up();
    },
    /** Closes the window without the question about unsaved photos. */
    close: async () => { await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {}); await app.close().catch(() => {}); },
  };
  return me;
}
