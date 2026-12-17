// Testes locais e determinísticos contra as fixtures em http://localhost:8907.
const { test, expect, collectExtensionErrors } = require('./helpers/extension');

const DATA_PAGE = 'http://localhost:8907/video-page.html';
const BLOB_PAGE = 'http://localhost:8907/blob-video.html';
const HTTP_PAGE = 'http://localhost:8907/http-video.html';

test.describe('extensão carregada', () => {
  test('a service worker da extensão fica registrada', async ({ serviceWorker, extensionId }) => {
    expect(extensionId).toMatch(/^[a-z]{32}$/);
    expect(serviceWorker.url()).toContain(`chrome-extension://${extensionId}/src/js/background.js`);
  });

  test('o popup renderiza e reflete o estado padrão', async ({ page, extensionId }) => {
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.locator('#extensionToggle')).toBeChecked();
    await expect(page.locator('#toggleStatus')).toHaveText('Ativado');
    await expect(page.locator('#debugModeToggle')).not.toBeChecked();
  });
});

test.describe('detecção de mídia na página local', () => {
  test('adiciona botão "Baixar" a um vídeo blob:', async ({ page }) => {
    const errors = collectExtensionErrors(page);
    await page.goto(BLOB_PAGE);
    await page.evaluate(() => window.makeBlobVideo());

    const container = page.locator('.pega-tudo-container');
    await expect(container).toHaveCount(1);
    await expect(container.locator('.pega-tudo-button').first()).toHaveText('Baixar');
    // Em <video> também deve existir o botão de gravação.
    await expect(container.locator('.pega-tudo-button').nth(1)).toHaveText('Gravar Tela');
    expect(errors).toEqual([]);
  });

  test('adiciona botão "Baixar" a uma imagem data:', async ({ page }) => {
    await page.goto(DATA_PAGE);
    const container = page.locator('.pega-tudo-container');
    await expect(container).toHaveCount(1);
    await expect(container.locator('.pega-tudo-button')).toHaveText('Baixar');
  });

  test('detecta mídia inserida dinamicamente', async ({ page }) => {
    await page.goto(DATA_PAGE);
    await page.evaluate(() => window.insertDynamicMedia());
    await expect(page.locator('#dynamic-slot .pega-tudo-container')).toHaveCount(1);
  });

  test('baixar imagem data: dispara um download', async ({ page }) => {
    await page.goto(DATA_PAGE);
    const container = page.locator('.pega-tudo-container');
    const downloadPromise = page.waitForEvent('download');
    await container.locator('.pega-tudo-button').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^data_\d+\.svg$/);
  });

  test('baixar vídeo blob: dispara um download', async ({ page }, testInfo) => {
    await page.goto(BLOB_PAGE);
    await page.evaluate(() => window.makeBlobVideo());
    const container = page.locator('.pega-tudo-container');
    await expect(container).toHaveCount(1);

    const screenshot = await page.screenshot();
    await testInfo.attach('video-blob-com-botao', { body: screenshot, contentType: 'image/png' });
    await page.screenshot({ path: 'test-results/screenshots/video-blob-com-botao.png' });

    const downloadPromise = page.waitForEvent('download');
    await container.locator('.pega-tudo-button').first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^blob_\d+\.webm$/);
  });

  test('desligar a extensão remove a interface e impede novos botões', async ({ page, serviceWorker }) => {
    await page.goto(DATA_PAGE);
    await expect(page.locator('.pega-tudo-container').first()).toBeVisible();

    await serviceWorker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'http://localhost:8907/*' });
      await chrome.tabs.sendMessage(tab.id, { action: 'toggleExtension', enabled: false });
    });
    await expect(page.locator('.pega-tudo-container')).toHaveCount(0);

    await page.evaluate(() => window.insertDynamicMedia());
    await page.waitForTimeout(500);
    await expect(page.locator('#dynamic-slot .pega-tudo-container')).toHaveCount(0);
  });
});

test.describe('descoberta de mídia via rede', () => {
  test('mediaDiscovered chega ao content script após fetch de vídeo', async ({ page }) => {
    await page.goto(HTTP_PAGE);
    await page.evaluate(() => window.fetchHttpVideo());
    await expect(page.locator('.pega-tudo-container')).toHaveCount(1);
  });
});
