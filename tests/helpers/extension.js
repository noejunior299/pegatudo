// Shared fixtures: launch Chromium with the extension loaded.
const path = require('path');
const { test: base, chromium, expect } = require('@playwright/test');

const extensionPath = path.resolve(__dirname, '..', '..');

const test = base.extend({
  // A persistent context is required for extensions in Chromium.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      headless: false,
      viewport: { width: 1280, height: 800 },
      acceptDownloads: true,
      downloadsPath: path.join(__dirname, '..', '..', 'test-results', 'downloads'),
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

// Collects console/page errors that came from the extension.
// `chrome-extension://invalid/` is a sentinel URL that pages request on purpose
// (feature detection), so it is not an extension error.
function collectExtensionErrors(page) {
  const fromExtension = (blob) =>
    /chrome-extension:\/\//.test(blob) && !blob.includes('chrome-extension://invalid/');

  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && fromExtension(JSON.stringify(msg.location()) + msg.text())) {
      errors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    if (/chrome-extension:\/\//.test(err.stack || '')) errors.push(err.message);
  });
  return errors;
}

// Makes the tab showing `url` the active one (page.bringToFront() is not
// reliable for chrome.tabs.query({ active: true })).
async function activateTab(serviceWorker, url) {
  await serviceWorker.evaluate(async (tabUrl) => {
    const [tab] = await chrome.tabs.query({ url: tabUrl });
    await chrome.tabs.update(tab.id, { active: true });
  }, url);
}

module.exports = { test, expect, collectExtensionErrors, activateTab };
