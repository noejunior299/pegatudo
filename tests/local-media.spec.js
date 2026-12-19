// Local, deterministic tests against the fixtures served at http://localhost:8907.
const { test, expect, collectExtensionErrors, activateTab } = require('./helpers/extension');

const DATA_PAGE = 'http://localhost:8907/video-page.html';
const BLOB_PAGE = 'http://localhost:8907/blob-video.html';
const HTTP_PAGE = 'http://localhost:8907/http-video.html';
const IFRAME_PAGE = 'http://localhost:8907/iframe.html';
const META_PAGE = 'http://localhost:8907/meta-media.html';
const LIVE_PAGE = 'http://localhost:8907/live-video.html';

async function getMediaFromTab(serviceWorker, tabUrl) {
  return serviceWorker.evaluate(async (url) => {
    try {
      const [tab] = await chrome.tabs.query({ url });
      return await chrome.tabs.sendMessage(tab.id, { action: 'getMedia' });
    } catch {
      return { media: [] };
    }
  }, tabUrl);
}

test.describe('extension loaded', () => {
  test('the extension service worker is registered', async ({ serviceWorker, extensionId }) => {
    expect(extensionId).toMatch(/^[a-z]{32}$/);
    expect(serviceWorker.url()).toContain(`chrome-extension://${extensionId}/src/js/background.js`);
  });

  test('the popup renders and reflects the default state', async ({ page, extensionId }) => {
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.locator('#extensionToggle')).toBeChecked();
    await expect(page.locator('#toggleStatus')).toHaveText('Enabled');
    await expect(page.locator('#debugModeToggle')).not.toBeChecked();
    // Toggles must be reachable by their accessible name.
    await expect(page.getByRole('checkbox', { name: 'Enable extension' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Debug mode' })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Video buttons' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Image buttons' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'SVG buttons' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Capture Stream' })).toBeVisible();
  });
});

test.describe('media detection on the local page', () => {
  test('adds a "Download" button to a blob: video', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto(BLOB_PAGE);
    await page.evaluate(() => window.makeBlobVideo());

    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);
    await expect(container.locator('.grab-everything-button').first()).toHaveText('Download');
    // A <video> must also get the recording buttons.
    await expect(container.locator('.grab-everything-button').nth(1)).toHaveText('Record Screen');
    await expect(container.locator('.grab-everything-button').nth(2)).toHaveText('Record Video');
    await expect(container.locator('.grab-everything-button').nth(3)).toHaveText('Capture Stream');
    expect(errors).toEqual([]);
  });

  test('failed download shows feedback on the button instead of an alert', async ({ page }) => {
    await page.goto(BLOB_PAGE);
    // Revoke the blob URL: both fetch and the XHR fallback will fail.
    await page.evaluate(async () => {
      const url = await window.makeBlobVideo();
      URL.revokeObjectURL(url);
    });

    const button = page.locator('.grab-everything-container .grab-everything-button').first();
    await expect(button).toHaveText('Download');
    await button.click();
    await expect(button).toHaveText('Failed');
    await expect(button).toHaveText('Download', { timeout: 10_000 }); // resets after 3s
  });

  test('MediaStream (srcObject) video gets the record buttons only', async ({ page }) => {
    await page.goto(LIVE_PAGE);
    await page.evaluate(() => window.startLiveStream());

    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);
    const buttons = container.locator('.grab-everything-button');
    // No URL to download, but the video can be recorded/captured.
    await expect(buttons).toHaveCount(3);
    await expect(buttons.first()).toHaveText('Record Screen');
    await expect(buttons.nth(1)).toHaveText('Record Video');
    await expect(buttons.nth(2)).toHaveText('Capture Stream');
  });

  test('adds a "Download" button to a data: image', async ({ page }) => {    await page.goto(DATA_PAGE);
    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);
    await expect(container.locator('.grab-everything-button')).toHaveText('Download');
  });

  test('detects dynamically inserted media', async ({ page }) => {
    await page.goto(DATA_PAGE);
    await page.evaluate(() => window.insertDynamicMedia());
    await expect(page.locator('.grab-everything-container')).toHaveCount(2);
  });

  test('a mutation storm still adds buttons to every media element', async ({ page }) => {
    await page.goto(DATA_PAGE);
    await page.evaluate(() => window.insertManyMedia(50));
    // 1 static data: image + the 50 inserted ones.
    await expect(page.locator('.grab-everything-container')).toHaveCount(51);
  });

  test('downloading a data: image triggers a download', async ({ page }) => {
    await page.goto(DATA_PAGE);
    const container = page.locator('.grab-everything-container');
    const downloadPromise = page.waitForEvent('download');
    await container.locator('.grab-everything-button').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^data_\d+\.svg$/);
  });

  test('downloading a blob: video triggers a download', async ({ page }, testInfo) => {
    await page.goto(BLOB_PAGE);
    await page.evaluate(() => window.makeBlobVideo());
    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);

    const screenshot = await page.screenshot();
    await testInfo.attach('blob-video-with-button', { body: screenshot, contentType: 'image/png' });
    await page.screenshot({ path: 'test-results/screenshots/blob-video-with-button.png' });

    const downloadPromise = page.waitForEvent('download');
    await container.locator('.grab-everything-button').first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^blob_\d+\.webm$/);
  });

  test('recording a playing video captures a downloadable webm', async ({ page }) => {
    await page.goto(BLOB_PAGE);
    await page.evaluate(async () => {
      await window.makeBlobVideo();
      const video = document.getElementById('blob-video');
      video.muted = true;
      video.loop = true; // the generated clip is short: keep frames flowing
      await video.play().catch(() => {});
    });
    // Only start capturing once frames are actually being produced.
    await expect
      .poll(() => page.evaluate(() => document.getElementById('blob-video').currentTime), { timeout: 10_000 })
      .toBeGreaterThan(0);

    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);
    const captureButton = container.locator('.grab-everything-button').nth(2);
    await expect(captureButton).toHaveText('Record Video');

    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
    await captureButton.click(); // start capture
    await expect(captureButton).toHaveText('Stop Capture');
    await page.waitForTimeout(2000);
    await captureButton.click(); // stop capture -> download

    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^capture_\d+\.webm$/);
  });

  test('disabling the extension removes the UI and blocks new buttons', async ({ page, serviceWorker }) => {
    await page.goto(DATA_PAGE);
    await expect(page.locator('.grab-everything-container').first()).toBeVisible();

    await serviceWorker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'http://localhost:8907/*' });
      await chrome.tabs.sendMessage(tab.id, { action: 'toggleExtension', enabled: false });
    });
    await expect(page.locator('.grab-everything-container')).toHaveCount(0);

    await page.evaluate(() => window.insertDynamicMedia());
    await page.waitForTimeout(500);
    await expect(page.locator('.grab-everything-container')).toHaveCount(0);
  });
});

test.describe('popup media list', () => {
  test('content script answers getMedia with the detected media', async ({ page, serviceWorker }) => {
    await page.goto(BLOB_PAGE);
    await page.evaluate(() => window.makeBlobVideo());
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);

    const response = await serviceWorker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'http://localhost:8907/blob-video.html' });
      return chrome.tabs.sendMessage(tab.id, { action: 'getMedia' });
    });
    expect(response.media).toHaveLength(1);
    expect(response.media[0].url).toMatch(/^blob:/);
    expect(response.media[0].kind).toBe('video');
  });

  test('popup lists the active tab media and downloads it', async ({ context, page, extensionId, serviceWorker }) => {
    await page.goto(BLOB_PAGE);
    await page.evaluate(() => window.makeBlobVideo());
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    // The popup must see the media page as the active tab.
    await activateTab(serviceWorker, BLOB_PAGE);
    await popup.reload();

    const item = popup.locator('#mediaList li').first();
    await expect(item).toContainText('video: blob:');

    const downloadPromise = page.waitForEvent('download');
    await item.locator('button').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^blob_\d+\.webm$/);
  });

  test('og:video and og:image metadata appear in the media list', async ({ page, serviceWorker }) => {
    await page.goto(META_PAGE);

    await expect.poll(async () => {
      const response = await getMediaFromTab(serviceWorker, META_PAGE);
      return response.media.map((m) => m.url).sort();
    }).toEqual([
      'http://localhost:8907/sample.png',
      'http://localhost:8907/sample.webm',
    ]);

    const response = await getMediaFromTab(serviceWorker, META_PAGE);
    expect(response.media.every((m) => m.kind === 'meta')).toBe(true);
  });

  test('popup downloads an og:video entry through chrome.downloads', async ({ context, page, extensionId, serviceWorker }) => {
    await page.goto(META_PAGE);
    // Wait until the content script published the meta entries.
    await expect.poll(async () => (await getMediaFromTab(serviceWorker, META_PAGE)).media.length).toBe(2);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await activateTab(serviceWorker, META_PAGE);
    await popup.reload();

    const item = popup.locator('#mediaList li', { hasText: 'sample.webm' }).first();
    await expect(item).toBeVisible();
    await item.locator('button').click();

    await expect.poll(
      () => serviceWorker.evaluate(async () =>
        (await chrome.downloads.search({ url: 'http://localhost:8907/sample.webm' })).map((i) => i.state)),
      { timeout: 15_000 }
    ).toContain('complete');
  });

  test('popup Download All downloads every listed media', async ({ context, page, extensionId, serviceWorker }) => {
    await page.goto(META_PAGE);
    await expect.poll(async () => (await getMediaFromTab(serviceWorker, META_PAGE)).media.length).toBe(2);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await activateTab(serviceWorker, META_PAGE);
    await popup.reload();

    await expect(popup.locator('#mediaList li')).toHaveCount(2);
    await expect(popup.locator('#mediaTitle')).toHaveText('Media (2)');
    await popup.locator('#downloadAll').click();

    await expect.poll(
      () => serviceWorker.evaluate(async () => (await chrome.downloads.search({})).map((i) => i.url).sort()),
      { timeout: 20_000 }
    ).toEqual([
      'http://localhost:8907/sample.png',
      'http://localhost:8907/sample.webm',
    ]);
  });

  test('popup toggle disables and re-enables the extension on the active tab', async ({ context, page, extensionId, serviceWorker }) => {
    await page.goto(DATA_PAGE);
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await activateTab(serviceWorker, DATA_PAGE);
    await popup.reload();

    // Clicking the visible slider toggles the hidden checkbox.
    await popup.locator('label.toggle-switch').first().click();
    await expect(popup.locator('#toggleStatus')).toHaveText('Disabled');
    await expect(page.locator('.grab-everything-container')).toHaveCount(0);
    expect(await serviceWorker.evaluate(() => chrome.storage.sync.get('extensionEnabled')))
      .toEqual({ extensionEnabled: false });

    await popup.locator('label.toggle-switch').first().click();
    await expect(popup.locator('#toggleStatus')).toHaveText('Enabled');
    // Buttons must come back after re-enabling (processed elements are reset).
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);
  });

  test('popup can capture the stream of the active tab', async ({ context, page, extensionId, serviceWorker }) => {
    await page.goto(HTTP_PAGE);
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await activateTab(serviceWorker, HTTP_PAGE);
    await popup.reload();

    const captureToggle = popup.locator('#captureToggle');
    await captureToggle.click();
    await expect(captureToggle).toHaveText('Stop Stream Capture', { timeout: 15_000 });

    await page.evaluate(() => window.fetchHttpVideo());
    // Live segment counter next to the button.
    await expect(popup.locator('#captureMeta')).toContainText(/[1-9]\d* segments? captured/, { timeout: 15_000 });
    await captureToggle.click();
    await expect(captureToggle).toHaveText('Capture Stream');
    await expect(popup.locator('#captureMeta')).toBeHidden();

    await expect.poll(
      () => serviceWorker.evaluate(async () =>
        (await chrome.downloads.search({})).filter((item) => item.bytesReceived > 0).map((item) => item.mime)),
      { timeout: 30_000 }
    ).toContain('video/webm');
  });

  test('popup reflects a capture already running for the tab', async ({ context, page, extensionId, serviceWorker }) => {
    await page.goto(HTTP_PAGE);
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);
    const tabId = await serviceWorker.evaluate(async () =>
      (await chrome.tabs.query({ url: 'http://localhost:8907/http-video.html' }))[0].id);
    await serviceWorker.evaluate(async (id) => startMediaCapture(id), tabId);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await activateTab(serviceWorker, HTTP_PAGE);
    await popup.reload();

    const captureToggle = popup.locator('#captureToggle');
    await expect(captureToggle).toHaveText('Stop Stream Capture');
    // The capture state is also pushed to the page buttons.
    const pageCapture = page.locator('.grab-everything-container .grab-everything-button').nth(3);
    await expect(pageCapture).toHaveText('Stop Stream Capture', { timeout: 15_000 });

    await captureToggle.click();
    await expect(captureToggle).toHaveText('Capture Stream');
    await expect(pageCapture).toHaveText('Capture Stream', { timeout: 15_000 });
  });
});

test.describe('https media', () => {
  test('adds a Download button to an https video', async ({ page }) => {
    await page.goto(HTTP_PAGE);
    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);
    await expect(container.locator('.grab-everything-button').first()).toHaveText('Download');
  });

  test('downloading an https video goes through chrome.downloads', async ({ page, serviceWorker }) => {
    await page.goto(HTTP_PAGE);
    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);
    await container.locator('.grab-everything-button').first().click();

    // Playwright's CDP download interception renames files to GUIDs, so we assert
    // the download itself: right URL, mime type and completed state.
    await expect
      .poll(
        () => serviceWorker.evaluate(async () =>
          (await chrome.downloads.search({ url: 'http://localhost:8907/sample.webm' }))
            .map((item) => ({ state: item.state, mime: item.mime, bytes: item.bytesReceived }))),
        { timeout: 15_000 }
      )
      .toContainEqual({ state: 'complete', mime: 'video/webm', bytes: 8 });
  });

  test('network-discovered image gets a button when its element appears later', async ({ page }) => {
    await page.goto(DATA_PAGE);
    await page.evaluate(() => window.fetchImage());
    await page.evaluate(() => window.insertLateImage());
    await expect(page.locator('.grab-everything-container[data-media-url$="/sample.png"]')).toHaveCount(1);
  });

  test('https images get a hover-only button', async ({ page, serviceWorker }) => {
    await page.goto(HTTP_PAGE);
    // Only the video has a button by default; images are wired lazily.
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);

    // Https images are also listed in the popup registry.
    await expect.poll(async () => (await getMediaFromTab(serviceWorker, HTTP_PAGE)).media.map((m) => m.url))
      .toContain('http://localhost:8907/sample.png');

    const container = page.locator('.grab-everything-container[data-media-url$="/sample.png"]');
    await expect(container).toHaveCount(0);

    await page.locator('#http-img').hover();
    await expect(container).toHaveCount(1);
    await expect(container).toHaveClass(/visible/);

    await page.locator('h1').hover();
    await expect(container).not.toHaveClass(/visible/);
  });

  test('content script also runs inside iframes', async ({ page }) => {
    await page.goto(IFRAME_PAGE);
    const frame = page.frame({ url: /blob-video\.html/ }) ??
      await page.waitForEvent('framenavigated', { predicate: (f) => /blob-video\.html/.test(f.url()) });

    await frame.waitForFunction(() => typeof window.makeBlobVideo === 'function');
    await frame.evaluate(() => window.makeBlobVideo());
    await expect(page.frameLocator('#media-frame').locator('.grab-everything-container')).toHaveCount(1);
  });
});

test.describe('stream capture', () => {
  test('captures network media segments, counts them on the badge and assembles the file', async ({ page, serviceWorker }) => {
    await page.goto(HTTP_PAGE);
    const container = page.locator('.grab-everything-container');
    await expect(container).toHaveCount(1);
    const streamButton = container.locator('.grab-everything-button').nth(3);
    await expect(streamButton).toHaveText('Capture Stream');

    const tabId = await serviceWorker.evaluate(async () =>
      (await chrome.tabs.query({ url: 'http://localhost:8907/http-video.html' }))[0]?.id);
    const badge = () => serviceWorker.evaluate(async (id) => chrome.action.getBadgeText({ tabId: id }), tabId);

    await streamButton.click();
    await expect(streamButton).toHaveText('Stop Stream Capture', { timeout: 15_000 });

    // Requests made after the debugger is attached are the captured segments.
    await page.evaluate(() => window.fetchHttpVideo());
    await expect.poll(badge, { timeout: 15_000 }).toMatch(/^[1-9]\d*$/);

    await page.evaluate(() => window.fetchHttpVideo());
    await page.waitForTimeout(500);
    await streamButton.click();
    await expect.poll(badge, { timeout: 15_000 }).toBe('');

    await expect.poll(
      () => serviceWorker.evaluate(async () =>
        (await chrome.downloads.search({})).filter((item) => item.bytesReceived > 0).map((item) => item.mime)),
      { timeout: 30_000 }
    ).toContain('video/webm');
  });
});

test.describe('media type settings', () => {
  test('popup settings control the page buttons', async ({ context, page, extensionId, serviceWorker }) => {
    await page.goto(HTTP_PAGE);
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await activateTab(serviceWorker, HTTP_PAGE);
    await popup.reload();

    // Disabling videos removes the video toolbar.
    await popup.locator('#mediaVideoToggle').evaluate((el) => el.click());
    await expect(page.locator('.grab-everything-container')).toHaveCount(0);

    // Re-enabling brings it back.
    await popup.locator('#mediaVideoToggle').evaluate((el) => el.click());
    await expect(page.locator('.grab-everything-container')).toHaveCount(1);

    // Disabling images blocks the hover button for a plain image.
    await popup.locator('#mediaImageToggle').evaluate((el) => el.click());
    await page.locator('#http-img').hover();
    await page.waitForTimeout(300);
    await expect(page.locator('.grab-everything-container[data-media-url$="/sample.png"]')).toHaveCount(0);
  });
});

test.describe('recording quality', () => {
  test('the popup stores the chosen bitrate', async ({ page, extensionId, serviceWorker }) => {
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.locator('#recordQuality')).toHaveValue('8000000');
    await page.selectOption('#recordQuality', '16000000');
    expect(await serviceWorker.evaluate(() => chrome.storage.sync.get('recordVideoBitrate')))
      .toEqual({ recordVideoBitrate: 16000000 });
  });
});
