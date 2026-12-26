import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, settled } from './helpers';

const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';

async function boot(page: Page, path: string) {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${BOT}/**`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(path);
}

const settings = (page: Page) => page.locator('.ns-page[data-page="settings"]');

test('Weeks and Settings are real pages; Weeks has its own top row instead of a large title', async ({ page }) => {
  await boot(page, '/?tab=money'); // the old Money address opens Weeks (Part 12)
  const fin = page.locator('.ns-page[data-page="weeks"]');
  await expect(fin).toBeVisible();
  await expect(page.getByRole('region', { name: 'Weeks' })).toBeVisible();
  await expect(fin.getByRole('heading', { name: 'Weeks', level: 1 })).toBeHidden(); // owner, 2026-12-18: the tabs at the top instead
  await expect(fin.locator('.wk-top').getByRole('tablist', { name: 'Weeks views' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Weeks' })).toHaveAttribute('aria-current', 'page');
  await fin.getByRole('button', { name: 'Settings' }).click();
  await expect(settings(page)).toBeVisible();
  await expect(page).toHaveURL(/tab=settings/);
  await expect(fin).toBeHidden();
});

test('a pushed screen closes with Back; the segmented control remembers its value', async ({ page }) => {
  await boot(page, '/?tab=settings&debug');
  const pg = settings(page);
  await pg.getByRole('button', { name: /Push a screen/ }).click();
  const layer = pg.locator('.ns-layer');
  await expect(layer.getByRole('heading', { name: 'Pushed screen' })).toBeVisible();
  await page.goBack();
  await expect(layer).toHaveCount(0);
  await expect(page).toHaveURL(/tab=settings/);

  await pg.getByRole('tab', { name: 'Two' }).click();
  await expect(pg.getByRole('tab', { name: 'Two' })).toHaveAttribute('aria-selected', 'true');
  await page.reload();
  await expect(pg.getByRole('tab', { name: 'Two' })).toHaveAttribute('aria-selected', 'true');
});

test('a sheet closes with Esc, traps focus, and gives focus back to its opener', async ({ page }) => {
  await boot(page, '/?tab=settings&debug');
  const opener = settings(page).getByRole('button', { name: /Open a sheet/ });
  await opener.click();
  const dlg = page.getByRole('dialog', { name: 'A sheet' });
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute('aria-modal', 'true');
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.ns-sheet'))).toBe(true);
  }
  const box = (await dlg.boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(page.viewportSize()!.height * 0.92 + 1);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(opener).toBeFocused();
});

for (const theme of ['light', 'dark'] as const) {
  test(`the UI kit is axe-clean and tap targets are 44 px (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await boot(page, '/?tab=settings&debug');
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const pg = settings(page);
    await expect(pg).toBeVisible();
    const check = async () => {
      await settled(page);
      const r = await new AxeBuilder({ page }).include('.ns-page[data-page="settings"], .ns-sheet-root').analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    };
    await check();
    for (const b of await pg.locator('button').all()) if (await b.isVisible()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await pg.getByRole('button', { name: /Push a screen/ }).click();
    await page.waitForTimeout(350);
    await check();
    await page.goBack();
    await page.getByRole('button', { name: /Open a sheet/ }).click();
    await page.waitForTimeout(350);
    await check();
    await page.screenshot({ path: `tests/e2e/shots/uikit-${theme}.png` });
  });
}
