// Testes no X (Twitter). A home pública roda sem login; fluxos logados
// só rodam quando cookies são fornecidos via X_COOKIES_JSON.
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

test.describe('X (x.com)', () => {
  test('injetar a extensão não quebra a home pública', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto('https://x.com/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    // A home pública mostra o mural de login ("Happening now.").
    await expect(page.getByRole('heading', { name: /happening now/i })).toBeVisible({ timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test.describe('sessão autenticada', () => {
    test.skip(!process.env.X_COOKIES_JSON, 'Defina X_COOKIES_JSON (cookies do x.com) para rodar este teste.');

    test('vídeo do feed logado recebe o botão', async ({ context, page }) => {
      const cookies = JSON.parse(process.env.X_COOKIES_JSON);
      await context.addCookies(cookies);
      const errors = collectExtensionErrors(page);
      await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded' });

      const video = page.locator('video').first();
      await expect(video).toBeAttached({ timeout: 60_000 });
      await expect(page.locator('video + .pega-tudo-container').first()).toBeAttached({ timeout: 30_000 });
      expect(errors).toEqual([]);
    });
  });
});
