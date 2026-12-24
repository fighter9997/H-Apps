import path from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: '*.spec.js',
  timeout: 240000,
  workers: 1,
  reporter: [['list']],
  outputDir: path.join(import.meta.dirname, '..', '..', 'e2e-results'),
});
