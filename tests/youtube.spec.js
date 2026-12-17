// Testes em página real do YouTube (pública, sem login).
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

// "Me at the zoo" - primeiro vídeo do YouTube, curto e estável.
const VIDEO_URL = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

async function dismissConsent(page) {
  for (const name of [/aceitar tudo/i, /accept all/i, /rejeitar tudo/i, /reject all/i]) {
    const button = page.getByRole('button', { name });
    if (await button.first().isVisible().catch(() => false)) {
      await button.first().click().catch(() => {});
      return;
    }
  }
}

test.describe('YouTube', () => {
  test('injetar a extensão não quebra a página', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto(VIDEO_URL, { waitUntil: 'domcontentloaded' });
    await dismissConsent(page);
    await expect(page.locator('video').first()).toBeAttached({ timeout: 30_000 });
    await expect(page).toHaveTitle(/YouTube/);
    expect(errors).toEqual([]);
  });

  test('o vídeo do player (blob:/MSE) recebe o botão de download', async ({ page }) => {
    await page.goto(VIDEO_URL, { waitUntil: 'domcontentloaded' });
    await dismissConsent(page);

    // Em IPs de datacenter o YouTube mostra "Sign in to confirm you're not a bot"
    // e nem carrega o player: sem player, não há o que testar.
    const botWall = page.getByRole('dialog', { name: /not a bot/i });
    const wallAppeared = await botWall.waitFor({ state: 'visible', timeout: 30_000 }).then(() => true, () => false);
    test.skip(wallAppeared, 'YouTube bloqueou o player com verificação anti-bot');

    const video = page.locator('video').first();
    await expect(video).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('.pega-tudo-container').first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('.pega-tudo-button').first()).toHaveText('Baixar');
  });
});
