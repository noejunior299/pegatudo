// Fixtures compartilhadas: sobe o Chromium com a extensão carregada.
const path = require('path');
const { test: base, chromium, expect } = require('@playwright/test');

const extensionPath = path.resolve(__dirname, '..', '..');

const test = base.extend({
  // Persistent context é obrigatório para extensões no Chromium.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      headless: false,
      viewport: { width: 1280, height: 800 },
      acceptDownloads: true,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--no-first-run',
      ],
    });
    await use(context);
    await context.close();
  },

  extensionId: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    await use(new URL(sw.url()).host);
  },

  serviceWorker: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    await use(sw);
  },

  page: async ({ context }, use) => {
    const page = await context.newPage();
    await use(page);
    await page.close();
  },
});

// Junta erros de console/página que vieram da extensão.
function collectExtensionErrors(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /chrome-extension:\/\//.test(JSON.stringify(msg.location()) + msg.text())) {
      errors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    if (/chrome-extension:\/\//.test(err.stack || '')) errors.push(err.message);
  });
  return errors;
}

module.exports = { test, expect, collectExtensionErrors };
