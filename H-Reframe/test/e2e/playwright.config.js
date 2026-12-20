'use strict';
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.js',
  timeout: 240000,
  workers: 1,
  reporter: [['list']],
  outputDir: require('node:path').join(__dirname, '..', '..', 'e2e-results'),
});
