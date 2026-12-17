// Tests on real public sites with video in the main frame.
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

// Public Vimeo video ("The New Vimeo Player").
const VIMEO_URL = 'https://vimeo.com/76979871';

test.describe('Vimeo', () => {
  test('player video gets the buttons', async ({ page }, testInfo) => {
    const errors = collectExtensionErrors(page);
    await page.goto(VIMEO_URL, { waitUntil: 'domcontentloaded' });

    // The player uses MediaSource: the <video> src is blob:. The player recreates
    // the element, so we resolve the video on the fly via evaluate instead of holding the locator.
    await page.waitForFunction(() => !!document.querySelector('video'), null, { timeout: 45_000 });
    await page.evaluate(() => document.querySelector('video')?.scrollIntoView({ block: 'center' }));

    const container = page.locator('.grab-everything-container').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    await expect(container.locator('.grab-everything-button').first()).toHaveText('Download');
    // A <video> must also get the recording button.
    await expect(container.locator('.grab-everything-button').nth(1)).toHaveText('Record Screen');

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

    const container = page.locator('.grab-everything-container').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await container.locator('.grab-everything-button').first().dispatchEvent('click');
    await downloadPromise;
  });
});
