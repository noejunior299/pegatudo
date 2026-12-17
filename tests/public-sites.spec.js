// Testes em sites públicos reais com vídeo no frame principal.
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

// Vídeo público do Vimeo ("The New Vimeo Player").
const VIMEO_URL = 'https://vimeo.com/76979871';

test.describe('Vimeo', () => {
  test('vídeo do player recebe os botões', async ({ page }, testInfo) => {
    const errors = collectExtensionErrors(page);
    await page.goto(VIMEO_URL, { waitUntil: 'domcontentloaded' });

    // O player usa MediaSource: o src do <video> é blob:. O player recria o
    // elemento, então resolvemos o vídeo na hora via evaluate em vez de segurar o locator.
    await page.waitForFunction(() => !!document.querySelector('video'), null, { timeout: 45_000 });
    await page.evaluate(() => document.querySelector('video')?.scrollIntoView({ block: 'center' }));

    const container = page.locator('.pega-tudo-container').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    await expect(container.locator('.pega-tudo-button').first()).toHaveText('Baixar');
    // Em <video> também deve existir o botão de gravação.
    await expect(container.locator('.pega-tudo-button').nth(1)).toHaveText('Gravar Tela');

    // Evidência visual do botão sobre o player.
    await page.waitForTimeout(2000);
    const screenshot = await page.screenshot();
    await testInfo.attach('vimeo-player-com-botao', { body: screenshot, contentType: 'image/png' });
    await page.screenshot({ path: 'test-results/screenshots/vimeo-player-com-botao.png' });

    expect(errors).toEqual([]);
  });

  // #14: o blob: do player MSE não é um Blob - fetch() falha ("Download failed").
  test.fixme('baixar o vídeo do player dispara um download', async ({ page }) => {
    await page.goto(VIMEO_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.querySelector('video'), null, { timeout: 45_000 });

    const container = page.locator('.pega-tudo-container').first();
    await expect(container).toBeAttached({ timeout: 30_000 });
    const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await container.locator('.pega-tudo-button').first().dispatchEvent('click');
    await downloadPromise;
  });
});
