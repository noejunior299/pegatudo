// Tests on X (Twitter). The public home works without login; logged-in
// flows only run when cookies are provided via X_COOKIES_JSON.
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

test.describe('X (x.com)', () => {
  test('injecting the extension does not break the public home page', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://x.com/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    // The public home shows the login wall ("Happening now.").
    await expect(page.getByRole('heading', { name: /happening now/i })).toBeVisible({ timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test.describe('authenticated session', () => {
    test.skip(!process.env.X_COOKIES_JSON, 'Set X_COOKIES_JSON (x.com cookies) to run this test.');

    test('video in the logged-in feed gets the button', async ({ context, page }) => {
      const cookies = JSON.parse(process.env.X_COOKIES_JSON);
      await context.addCookies(cookies);
      const errors = collectExtensionErrors(page);
      await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded' });

      const video = page.locator('video').first();
      await expect(video).toBeAttached({ timeout: 60_000 });
      await expect(page.locator('.grab-everything-container').first()).toBeAttached({ timeout: 30_000 });
      expect(errors).toEqual([]);
    });
  });
});
