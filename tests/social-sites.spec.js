// Tests on public social sites: Facebook, Instagram and TikTok.
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

test.describe('Facebook', () => {
  test('injecting the extension does not break the login wall', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page).toHaveTitle(/Facebook/);
    expect(errors).toEqual([]);
  });
});

test.describe('Instagram', () => {
  test('injecting the extension does not break the login wall', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page).toHaveTitle(/Instagram/);
    expect(errors).toEqual([]);
  });
});

test.describe('TikTok', () => {
  test('blob: video gets the download button', async ({ page }, testInfo) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://www.tiktok.com/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('video').first()).toBeAttached({ timeout: 45_000 });
    const container = page.locator('.grab-everything-container[data-media-url^="blob:"]').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    await expect(container.locator('.grab-everything-button').first()).toHaveText('Download');

    const screenshot = await page.screenshot();
    await testInfo.attach('tiktok-video-with-button', { body: screenshot, contentType: 'image/png' });
    await page.screenshot({ path: 'test-results/screenshots/tiktok-video-with-button.png' });

    expect(errors).toEqual([]);
  });
});

test.describe('Bluesky', () => {
  test('injecting the extension does not break the public home', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://bsky.app/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page).toHaveTitle(/Bluesky/i);
    expect(errors).toEqual([]);
  });
});

test.describe('Twitch', () => {
  test('injecting the extension does not break the home', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://www.twitch.tv/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page).toHaveTitle(/Twitch/i);
    expect(errors).toEqual([]);
  });
});

test.describe('Dailymotion', () => {
  test('injecting the extension does not break the home', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://www.dailymotion.com/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page).toHaveTitle(/Dailymotion/i);
    expect(errors).toEqual([]);
  });
});

test.describe('SoundCloud', () => {
  test('injecting the extension does not break the home', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://soundcloud.com/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page).toHaveTitle(/SoundCloud/i);
    expect(errors).toEqual([]);
  });
});
