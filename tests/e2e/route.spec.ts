import { expect, test } from '@playwright/test';
import { longPressMap, mockGeocodeAndRoute, mockMapNetwork } from './helpers';

test('search two places and get a route with alternatives', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');

  await page.getByPlaceholder('Start (address, place, or lat, lng)').fill('Newark');
  await page.getByRole('listbox').getByRole('option').first().click();
  await expect(page.getByPlaceholder('Start (address, place, or lat, lng)')).toHaveValue(
    'Newark, New Jersey',
  );

  await page.getByPlaceholder('Destination').fill('Milwaukee');
  await page.getByRole('listbox').getByRole('option').first().click();

  const card = page.locator('.route-card');
  await expect(card.locator('.hh-side')).toHaveCount(2, { timeout: 15_000 });
  // head to head: the shorter route is best (the times differ by less than half an hour)
  await expect(card.locator('.hh-row[data-factor="miles"] .hh-main').first()).toContainText('870 mi');
  await expect(card.locator('.hh-row[data-factor="time"] .hh-sub').first()).toHaveText(/^there [A-Z][a-z]{2} \d\d:\d\d$/);

  const hasRoute = await page.evaluate(
    () => window.__map?.getSource('route') != null && window.__map?.getLayer('route-line') != null,
  );
  expect(hasRoute).toBe(true);
  await expect(page.locator('.wp-marker')).toHaveCount(2);

  const toggle = page.getByRole('button', { name: 'Collapse route planner' });
  if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false')
    await toggle.click();
  await card.locator('.hh-side').nth(1).click();
  await expect(card.locator('.hh-side').nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('inspect popup sets a waypoint via event and swap works', async ({ page }) => {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await longPressMap(page, 0.6, 0.6);
  await page.getByRole('button', { name: 'Route from here' }).click();
  await expect(page.getByPlaceholder('Start (address, place, or lat, lng)')).toHaveValue(/Broad Street/);
  await page.getByRole('button', { name: /Swap/ }).click();
  await expect(page.getByPlaceholder('Destination')).toHaveValue(/Broad Street/);
});

test('settings dialog persists units and key', async ({ page }) => {
  await mockMapNetwork(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Metric (km, m)').check();
  await page.getByLabel('OpenRouteService API key').fill('abc123');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => page.evaluate(() => window.__store?.get().units)).toBe('metric');
  expect(await page.evaluate(() => window.__store?.get().orsApiKey)).toBe('abc123');
});
