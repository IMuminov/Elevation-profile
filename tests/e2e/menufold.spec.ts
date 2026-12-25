import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } }); // the folding is on, as for a user

test('the menu folds into one button, stays folded while scrolling and comes back after', async ({ page }) => {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?debug&tab=map');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const burger = page.getByRole('button', { name: 'Show menu' });
  const height = async () => (await page.locator('#map').boundingBox())!.height;

  await expect(burger).toBeVisible({ timeout: 6000 });
  await expect(nav).toBeHidden();
  const folded = await height();

  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 20);
    await page.waitForTimeout(100);
    await expect(page.locator('html')).toHaveAttribute('data-menu', 'closed');
  }
  await expect(nav).toBeVisible();
  await expect(burger).toBeHidden();
  expect(await height()).toBe(folded); // the menu floats: the page does not move

  await expect(burger).toBeVisible({ timeout: 4000 });
  await burger.click();
  await nav.getByRole('link', { name: 'Today' }).click();
  await expect(page.locator('.ns-page[data-page="today"]')).toBeVisible();
});
