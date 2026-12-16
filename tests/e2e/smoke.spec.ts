import { mockMapNetwork } from './helpers';
import { expect, test } from '@playwright/test';

test('app shell loads without console errors', async ({ page }) => {
  await mockMapNetwork(page);
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?map');
  await expect(page).toHaveTitle('US Elevation Profile');
  await expect(page.locator('#map')).toBeAttached();
  await expect(page.getByRole('heading', { name: 'Plan a route' })).toBeVisible();
  expect(errors).toEqual([]);
});
