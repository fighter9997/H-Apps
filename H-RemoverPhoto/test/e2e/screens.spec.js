// Takes the screenshots for the README. Runs only when H_REMOVERPHOTO_SHOTS names a folder.
import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { launch, folder, photo } from './person.js';

const SHOTS = process.env.H_REMOVERPHOTO_SHOTS;
test.skip(!SHOTS, 'screenshots only on request');

test('README screenshots', async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const dir = folder();
  const files = (names) => ['horse.jpg', 'dog.jpg', 'bird.jpg', 'vase.jpg'].map((n, i) => photo(dir, n, `${names[i]}.jpg`));
  for (const lang of ['ar', 'en']) {
    const me = await launch({ lang, size: [1280, 760] }), { page } = me;
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    await page.waitForTimeout(500);
    if (lang === 'ar') await shot('1-ar-home');
    await me.pick(files(lang === 'ar' ? ['حصان', 'كلب', 'طير', 'مزهرية'] : ['horse', 'dog', 'cockatoo', 'vase']));
    await me.allReady(4);
    await page.waitForTimeout(1200);
    if (lang === 'ar') {
      await page.click('[data-value="#2F6DB5"]');
      await page.click('[data-tab=size]'); await page.click('[data-frame=portrait]');
      await page.waitForTimeout(400);
      await shot('3-ar-size');
    } else {
      await page.click('.sw[data-value^="#F3D9A4"]'); await page.click('[data-shadow=soft]');
      await page.mouse.move(640, 740);
      await page.waitForTimeout(400);
      await shot('2-en-cut');
      await page.click('.tile:nth-child(2)');
      await page.click('[data-tab=erase]');
      await page.waitForTimeout(400);
      await me.rub(await me.spot(0.84, 0.15, 1024, 749), await me.spot(0.92, 0.19, 1024, 749), 20);
      await page.waitForTimeout(300);
      await shot('4-en-erase');
    }
    await me.close();
  }
});
