'use strict';
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { scene } = require('../integration/helpers');

const APP = path.join(__dirname, '..', '..');
const SHOTS = process.env.H_TWINS_SHOTS || '';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-e2e-'));
const photos = path.join(work, 'صور العائلة');
const outside = path.join(work, 'outside');
const tag = `${process.pid}${Date.now()}`; // unique names, so we can find them in the Trash

function put(rel, buf) {
  const p = path.join(photos, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf);
  return p;
}

const files = {};
test.beforeAll(async () => {
  const a = await scene(101);
  const b = await scene(202);
  const c = await scene(303);
  files.a = put('2025/عيد.jpg', a);
  files.aCopy = put(`backup/عيد ${tag} copy.jpg`, a);
  files.aSmall = put(`whatsapp/IMG-${tag}-WA0001.jpg`, await sharp(a).resize(640).jpeg({ quality: 55 }).toBuffer());
  files.b = put('2025/beach.jpg', b);
  files.bPng = put(`exports/beach-${tag}.png`, await sharp(b).resize(1200).png().toBuffer());
  files.c = put('2025/alone.jpg', c);
  fs.mkdirSync(outside, { recursive: true });
  files.outside = path.join(outside, 'عيد.jpg');
  fs.writeFileSync(files.outside, a);
});

test.afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

async function launch(lang, theme = 'light') {
  // H_TWINS_EXECUTABLE runs the same checks against the installed app.
  const exe = process.env.H_TWINS_EXECUTABLE;
  const args = exe ? [`--lang=${lang}`] : [APP, `--lang=${lang}`];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'h-twins-ud-'));
  const app = await electron.launch({ args, executablePath: exe || undefined, env: { ...process.env, H_TWINS_USER_DATA: userData } });
  await app.evaluate(({ nativeTheme }, t) => { nativeTheme.themeSource = t; }, theme);
  const page = await app.firstWindow();
  await page.emulateMedia({ colorScheme: theme });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForSelector('body[data-ready="1"]');
  return { app, page, errors };
}

async function stubFolder(app, p) {
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, p);
}

// Answers the "move to Trash?" question: 1 = move, 0 = cancel. Records what was asked.
async function stubConfirm(app, answer) {
  await app.evaluate(({ dialog }, a) => {
    globalThis.__asked = [];
    dialog.showMessageBox = async (_w, o) => {
      globalThis.__asked.push(o.message);
      return { response: a };
    };
  }, answer);
}

const asked = (app) => app.evaluate(() => globalThis.__asked || []);

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, name) });
}

function inTrash(name) {
  if (process.platform === 'darwin') return fs.existsSync(path.join(os.homedir(), '.Trash', name));
  if (process.platform === 'linux') {
    const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    return fs.existsSync(path.join(base, 'Trash', 'files', name));
  }
  return null; // Windows: the Recycle Bin renames files, so we only check they left the folder
}

const tile = (page, name) => page.locator('.tile', { has: page.locator('.tName', { hasText: name }) });

test('Arabic: find duplicates and look-alikes, mark, confirm, move to Trash', async () => {
  const { app, page, errors } = await launch('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#scanBtn')).toHaveText('دوّر');
  await shot(page, '0-ar-start.png');

  // Scanning with no folder gives a clear message.
  await page.click('#scanBtn');
  await expect(page.locator('#scanMsg')).toHaveText('ضيف فولدر واحد على الأقل');

  await stubFolder(app, photos);
  await page.click('#addFolder');
  await expect(page.locator('#folders li')).toHaveCount(1);

  await page.click('#scanBtn');
  await expect(page.locator('#sumText')).toContainText('لگيت مجموعتين، بيها 3 صور زايدة', { timeout: 120000 });
  await expect(page.locator('#sumSub')).toHaveText('دورت بـ 6 صور.');
  await expect(page.locator('.group')).toHaveCount(2);
  const g1 = page.locator('.group').filter({ has: page.locator('.tName', { hasText: 'عيد.jpg' }) });
  await expect(g1.locator('.tile')).toHaveCount(3);
  await expect(g1.locator('.chip')).toHaveText('متشابهة');
  await expect(page.locator('.tile', { has: page.locator('.tName', { hasText: 'alone.jpg' }) })).toHaveCount(0);
  // Thumbnails load.
  await expect(page.locator('.thumb img').first()).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 30000 });

  // Mark the extras: the biggest, best photo stays in each group.
  await page.click('#autoMark');
  await expect(page.locator('#markedText')).toContainText('معلّم 3 صور');
  await expect(tile(page, 'عيد.jpg').first().locator('.markBox')).not.toBeChecked();
  await expect(tile(page, 'beach.jpg').locator('.markBox')).not.toBeChecked();
  await expect(page.locator('.badge')).toHaveCount(2);
  await shot(page, '1-ar-light.png');

  // The last photo of a group can't be marked.
  await tile(page, 'beach.jpg').locator('.markBox').click();
  await expect(tile(page, 'beach.jpg').locator('.markBox')).not.toBeChecked();
  await expect(page.locator('#actionMsg')).toHaveText('لازم تبقى صورة وحدة على الأقل بكل مجموعة');

  // Compare two photos side by side.
  await g1.locator('.compareBtn').click();
  await expect(page.locator('#viewer')).toBeVisible();
  await expect(page.locator('.pane img').first()).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 30000 });
  await expect(page.locator('.pane img').nth(1)).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 30000 });
  await shot(page, '3-ar-compare.png');
  await page.keyboard.press('Escape');
  await expect(page.locator('#viewer')).toBeHidden();

  // Saying no to the question moves nothing.
  await stubConfirm(app, 0);
  await page.click('#trashBtn');
  await expect(page.locator('#actionMsg')).toHaveText('ما انتقل شي.');
  expect((await asked(app))[0]).toContain('راح أنقل 3 صور');
  for (const f of Object.values(files)) expect(fs.existsSync(f)).toBe(true);

  // The window can't ask to move every photo of a group, or a photo the scan didn't find.
  const ids = await page.$$eval('.group', (gs) => gs.map((g) => [...g.querySelectorAll('.tile')].map((t) => Number(t.dataset.id))));
  const forged = await page.evaluate(async (all) => {
    const out = [];
    for (const req of [all, [999999], ['../../etc/passwd']]) {
      try {
        await window.twins.trash(req);
        out.push('moved');
      } catch (e) {
        out.push(String(e.message));
      }
    }
    return out;
  }, ids[0]);
  expect(forged[0]).toContain('keep at least one');
  expect(forged[1]).toContain('Unknown photo');
  expect(forged[2]).toContain('Unknown photo');
  expect((await asked(app)).length).toBe(1); // no question was even shown for those

  // Saying yes moves exactly the marked photos to the Trash.
  await stubConfirm(app, 1);
  await page.click('#trashBtn');
  await expect(page.locator('#doneMsg')).toContainText('نقلت 3 صور لسلة المحذوفات', { timeout: 60000 });
  expect(fs.existsSync(files.aCopy)).toBe(false);
  expect(fs.existsSync(files.aSmall)).toBe(false);
  expect(fs.existsSync(files.bPng)).toBe(false);
  for (const k of ['a', 'b', 'c', 'outside']) expect(fs.existsSync(files[k])).toBe(true);
  for (const k of ['aCopy', 'aSmall', 'bPng']) {
    const t = inTrash(path.basename(files[k]));
    if (t !== null) expect(t, `${files[k]} should be in the Trash`).toBe(true);
  }
  await expect(page.locator('#sumText')).toHaveText('خلصت، ماكو صور مكررة باقية');
  await shot(page, '4-ar-done.png');
  expect(errors).toEqual([]);
  await app.close();
});

test('English, dark: exact mode ignores look-alikes', async () => {
  // put the copies back for this run
  const a = fs.readFileSync(files.a);
  fs.writeFileSync(files.aCopy, a);
  fs.writeFileSync(files.aSmall, await sharp(a).resize(640).jpeg({ quality: 55 }).toBuffer());
  const { app, page, errors } = await launch('en', 'dark');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await stubFolder(app, photos);
  await page.click('#addFolder');
  await page.check('input[name=mode][value=exact]', { force: true });
  await expect(page.locator('#levelBox')).toBeHidden();
  await page.click('#scanBtn');
  await expect(page.locator('#sumText')).toContainText('Found 1 group with 1 extra photo', { timeout: 120000 });
  await expect(page.locator('.group')).toHaveCount(1);
  await expect(page.locator('.chip')).toHaveText('Exact copies');
  await expect(page.locator('.tile')).toHaveCount(2);
  await page.click('#autoMark');
  await expect(page.locator('#markedText')).toContainText('1 marked');
  await shot(page, '2-en-dark.png');

  // Language switch keeps the results.
  await page.click('#langBtn');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('.chip')).toHaveText('نفس الصورة بالضبط');
  expect(errors).toEqual([]);
  await app.close();
});
