import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } }); // the folding is on, as for a user

async function boot(page: Page) {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?debug&tab=map');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
}

test('the menu folds into one button after 3 seconds, gives the map its room, and a touch brings it back', async ({ page }) => {
  await boot(page);
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const burger = page.getByRole('button', { name: 'Show menu' });
  const height = async () => (await page.locator('#map').boundingBox())!.height;

  await page.mouse.move(100, 300);
  await expect(nav).toBeVisible();
  await expect(burger).toBeHidden();
  const short = await height();

  await expect(burger).toBeVisible({ timeout: 6000 });
  await expect(nav).toBeHidden();
  await expect.poll(height).toBeGreaterThan(short);

  await page.mouse.move(120, 320);
  await expect(nav).toBeVisible();
  await expect(burger).toBeHidden();
  await expect.poll(height).toBe(short);

  await expect(burger).toBeVisible({ timeout: 6000 });
  await burger.click();
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Today' }).click();
  await expect(page.locator('.ns-page[data-page="today"]')).toBeVisible();
});
