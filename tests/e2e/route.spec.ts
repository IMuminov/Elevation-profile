import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

test('search two places and get a route with alternatives', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?debug');
  await page.waitForFunction(() => window.__map?.isStyleLoaded());

  await page.getByPlaceholder('Start (address, place, or lat, lng)').fill('Newark');
  await page.getByRole('listbox').getByRole('option').first().click();
  await expect(page.getByPlaceholder('Start (address, place, or lat, lng)')).toHaveValue(
    'Newark, New Jersey',
  );

  await page.getByPlaceholder('Destination').fill('Milwaukee');
  await page.getByRole('listbox').getByRole('option').first().click();

  const routes = page.locator('.rp-route');
  await expect(routes).toHaveCount(2, { timeout: 15_000 });
  await expect(routes.first()).toContainText('870 mi');
  await expect(routes.first()).toContainText('14 h 00 m');
  await expect(routes.first()).toContainText('I-80 W, I-90 W');
  await expect(routes.nth(1)).toContainText('I-76 W, I-90 W');

  const hasRoute = await page.evaluate(
    () => window.__map?.getSource('route') != null && window.__map?.getLayer('route-line') != null,
  );
  expect(hasRoute).toBe(true);
  await expect(page.locator('.wp-marker')).toHaveCount(2);

  const toggle = page.getByRole('button', { name: 'Collapse route planner' });
  if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false')
    await toggle.click();
  await routes.nth(1).click();
  await expect(routes.nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('inspect popup sets a waypoint via event and swap works', async ({ page }) => {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?debug');
  await page.waitForFunction(() => window.__map?.isStyleLoaded());
  const box = await page.locator('#map').boundingBox();
  await page.mouse.move(box!.x + box!.width * 0.6, box!.y + box!.height * 0.6);
  await page.mouse.down();
  await page.waitForTimeout(800); // tap-and-hold opens the inspect popup
  await page.mouse.up();
  await page.getByRole('button', { name: 'Route from here' }).click();
  await expect(page.getByPlaceholder('Start (address, place, or lat, lng)')).toHaveValue(/Broad Street/);
  await page.getByRole('button', { name: /Swap/ }).click();
  await expect(page.getByPlaceholder('Destination')).toHaveValue(/Broad Street/);
});

test('settings dialog persists units and key', async ({ page }) => {
  await mockMapNetwork(page);
  await page.goto('/?debug');
  await page.waitForFunction(() => window.__map?.isStyleLoaded());
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Metric (km, m)').check();
  await page.getByLabel('OpenRouteService API key').fill('abc123');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => page.evaluate(() => window.__store?.get().units)).toBe('metric');
  expect(await page.evaluate(() => window.__store?.get().orsApiKey)).toBe('abc123');
});
