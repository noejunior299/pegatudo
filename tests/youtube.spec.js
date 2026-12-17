// Tests on a real, public YouTube page (no login).
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

// "Me at the zoo" - the first YouTube video, short and stable.
const VIDEO_URL = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

async function dismissConsent(page) {
  for (const name of [/accept all/i, /reject all/i]) {
    const button = page.getByRole('button', { name });
    if (await button.first().isVisible().catch(() => false)) {
      await button.first().click().catch(() => {});
      return;
    }
  }
}

test.describe('YouTube', () => {
  test('injecting the extension does not break the page', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto(VIDEO_URL, { waitUntil: 'domcontentloaded' });
    await dismissConsent(page);
    await expect(page.locator('video').first()).toBeAttached({ timeout: 30_000 });
    await expect(page).toHaveTitle(/YouTube/);
    expect(errors).toEqual([]);
  });

  test('the player video (blob:/MSE) gets the download button', async ({ page }) => {
    await page.goto(VIDEO_URL, { waitUntil: 'domcontentloaded' });
    await dismissConsent(page);

    // On datacenter IPs YouTube shows "Sign in to confirm you're not a bot"
    // and never loads the player: with no player there is nothing to test.
    const botWall = page.getByRole('dialog', { name: /not a bot/i });
    const wallAppeared = await botWall.waitFor({ state: 'visible', timeout: 30_000 }).then(() => true, () => false);
    test.skip(wallAppeared, 'YouTube blocked the player with the anti-bot check');

    await expect(page.locator('video').first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('.grab-everything-container').first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('.grab-everything-button').first()).toHaveText('Download');
  });
});
