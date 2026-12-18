// Tests on a real, public YouTube page (no login).
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

// "Me at the zoo" - the first YouTube video, short and stable.
const VIDEO_URL = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

// Optional: a logged-in YouTube session (array of cookies in the same shape
// as context.addCookies) makes the player load on IPs that are otherwise
// anti-bot walled.
async function addYouTubeCookies(context) {
  if (!process.env.YOUTUBE_COOKIES_JSON) return;
  await context.addCookies(JSON.parse(process.env.YOUTUBE_COOKIES_JSON));
}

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
  test('injecting the extension does not break the page', async ({ context, page }) => {
    await addYouTubeCookies(context);
    const errors = collectExtensionErrors(page);
    await page.goto(VIDEO_URL, { waitUntil: 'domcontentloaded' });
    await dismissConsent(page);
    await page.waitForTimeout(2000);

    // This check is valid even on consent/anti-bot pages: it catches crashes
    // of the injected content script.
    expect(errors).toEqual([]);

    // Datacenter IPs may get consent walls or the anti-bot check: skip then.
    const playerLoaded = await page.locator('video').first()
      .waitFor({ state: 'attached', timeout: 30_000 }).then(() => true, () => false);
    test.skip(!playerLoaded, 'YouTube did not load the player in this environment');
    await expect(page).toHaveTitle(/YouTube/);
  });

  test('the player video (blob:/MSE) gets the download button', async ({ context, page }) => {
    await addYouTubeCookies(context);
    await page.goto(VIDEO_URL, { waitUntil: 'domcontentloaded' });
    await dismissConsent(page);

    // Datacenter IPs may get consent walls or the anti-bot check, so the player
    // never produces a blob: video: skip then.
    const playerReady = await page.waitForFunction(
      () => [...document.querySelectorAll('video')].some((v) => v.src.startsWith('blob:')),
      null, { timeout: 30_000 }).then(() => true, () => false);
    test.skip(!playerReady, 'YouTube did not load the player in this environment');

    await expect(page.locator('.grab-everything-container').first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('.grab-everything-button').first()).toHaveText('Download');
  });
});
