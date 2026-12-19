// Tests on real public sites with video in the main frame.
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

// Public Vimeo video ("The New Vimeo Player").
const VIMEO_URL = 'https://vimeo.com/76979871';

test.describe('W3Schools', () => {
  test('https video gets the Download button', async ({ page }) => {
    await page.goto('https://www.w3schools.com/html/html5_video.asp', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('video').first()).toBeAttached({ timeout: 30_000 });
    const container = page.locator('.grab-everything-container[data-media-url$=".mp4"]').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    await expect(container.locator('.grab-everything-button').first()).toHaveText('Download');
  });
});

test.describe('Vimeo', () => {
  test('player video gets the buttons', async ({ page }, testInfo) => {
    const errors = collectExtensionErrors(page);
    await page.goto(VIMEO_URL, { waitUntil: 'domcontentloaded' });

    // The player uses MediaSource: the <video> src is blob:. The player recreates
    // the element, so we resolve the video on the fly via evaluate instead of holding the locator.
    // Datacenter IPs (or consent walls) may prevent the player from loading: skip then.
    const playerLoaded = await page.waitForFunction(() => !!document.querySelector('video'), null, { timeout: 45_000 })
      .then(() => true, () => false);
    test.skip(!playerLoaded, 'Vimeo player did not load in this environment');
    await page.evaluate(() => document.querySelector('video')?.scrollIntoView({ block: 'center' }));

    const container = page.locator('.grab-everything-container[data-media-url^="blob:"]').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    await expect(container.locator('.grab-everything-button').first()).toHaveText('Download');
    // A <video> must also get the recording button.
    await expect(container.locator('.grab-everything-button').nth(1)).toHaveText('Record Screen');
    await expect(container.locator('.grab-everything-button').nth(2)).toHaveText('Record Video');
    await expect(container.locator('.grab-everything-button').nth(3)).toHaveText('Capture Stream');

    // #13: the buttons must be the topmost element at their position (not
    // covered by the player overlay or the sticky header).
    const clickable = await page.evaluate(() => {
      const el = document.querySelector('.grab-everything-container[data-media-url^="blob:"]');
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return hit === el;
    });
    expect(clickable).toBe(true);

    // Visual evidence of the buttons over the player.
    await page.waitForTimeout(2000);
    const screenshot = await page.screenshot();
    await testInfo.attach('vimeo-player-with-button', { body: screenshot, contentType: 'image/png' });
    await page.screenshot({ path: 'test-results/screenshots/vimeo-player-with-button.png' });

    expect(errors).toEqual([]);
  });

  // #14: the MSE player blob: is not a Blob - fetch() fails ("Download failed").
  test.fixme('downloading the player video triggers a download', async ({ page }) => {
    await page.goto(VIMEO_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.querySelector('video'), null, { timeout: 45_000 });

    const container = page.locator('.grab-everything-container[data-media-url^="blob:"]').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await container.locator('.grab-everything-button').first().dispatchEvent('click');
    await downloadPromise;
  });

  test('capturing the stream reassembles the media segments', async ({ page, serviceWorker }) => {
    await page.goto(VIMEO_URL, { waitUntil: 'domcontentloaded' });
    const playerLoaded = await page.waitForFunction(() => !!document.querySelector('video'), null, { timeout: 45_000 })
      .then(() => true, () => false);
    test.skip(!playerLoaded, 'Vimeo player did not load in this environment');

    const container = page.locator('.grab-everything-container[data-media-url^="blob:"]').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    const streamButton = container.locator('.grab-everything-button').nth(3);
    await expect(streamButton).toHaveText('Capture Stream');

    await streamButton.click();
    await expect(streamButton).toHaveText('Stop Stream Capture', { timeout: 15_000 });

    const vimeoTabId = await serviceWorker.evaluate(async () =>
      (await chrome.tabs.query({ url: 'https://vimeo.com/*' }))[0]?.id);
    // The action badge counts the captured segments while capturing.
    await expect.poll(
      () => serviceWorker.evaluate(async (tabId) => chrome.action.getBadgeText({ tabId }), vimeoTabId),
      { timeout: 15_000 }
    ).toMatch(/^[1-9]\d*$/);

    await page.waitForTimeout(6000); // let the player fetch a few segments
    await streamButton.click();
    await expect.poll(
      () => serviceWorker.evaluate(async (tabId) => chrome.action.getBadgeText({ tabId }), vimeoTabId),
      { timeout: 15_000 }
    ).toBe('');

    // The assembled file is downloaded via chrome.downloads (not a page download).
    await expect.poll(
      () => serviceWorker.evaluate(async () =>
        (await chrome.downloads.search({}))
          .filter((item) => item.bytesReceived > 1000)
          .map((item) => item.mime)),
      { timeout: 90_000 }
    ).toContain('video/mp4');
  });
});

test.describe('Internet Archive', () => {
  test('injecting the extension does not break the item page', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://archive.org/details/BigBuckBunny_124', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page).toHaveTitle(/Internet Archive/i);
    expect(errors).toEqual([]);
  });
});
