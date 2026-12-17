const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  webServer: {
    command: 'node tests/server.mjs',
    port: 8907,
    reuseExistingServer: !process.env.CI,
  },
});
