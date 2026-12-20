import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

// Two stops on the fixture route (its vertices), one far off it; the owner filled up at the Flying J.
const STOPS = {
  v: 1,
  stops: [
    [-77.22442, 41.24666, '101', 'P', 'Pilot Travel Center', '1 Exit Rd', 'Lock Haven', 'PA'],
    [-81.80246, 42.01309, '202', 'F', 'Flying J Travel Center', '2 Exit Rd', 'Erie', 'PA'],
    [-97, 32.7, '303', 'P', 'Pilot Travel Center', '3 Exit Rd', 'Dallas', 'TX'],
  ],
};
const FILL = {
  id: 'f1', gallons: 120, pricePerGal: 3.6, totalUsd: 432, when: '2026-12-10T08:00', whenIsNow: false,
  location: { lat: 42.0134, lng: -81.8021, label: null }, addedAt: '2026-12-10T08:00:00Z',
};

test('Pilot / Flying J stops along the selected route, a heart where the owner filled up', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.route('**/stops/pilot-flying-j.json', (r) => r.fulfill({ body: JSON.stringify(STOPS), contentType: 'application/json' }));
  await page.addInitScript((fill) => {
    localStorage.setItem('ep:fillups:v1', JSON.stringify({ v: 1, syncedAt: '2026-12-10T09:00:00Z', items: [fill] }));
  }, FILL);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await expect(page.locator('.stop-pin')).toHaveCount(0);

  await page.getByPlaceholder('Start (address, place, or lat, lng)').fill('Newark');
  await page.getByRole('listbox').getByRole('option').first().click();
  await page.getByPlaceholder('Destination').fill('Milwaukee');
  await page.getByRole('listbox').getByRole('option').first().click();
  await expect(page.locator('.rc-route')).toHaveCount(2, { timeout: 15_000 });

  await expect(page.locator('.stop-pin')).toHaveCount(2);
  const fav = page.locator('.stop-pin.is-fav');
  await expect(fav).toHaveCount(1);
  await expect(fav).toHaveAttribute('aria-label', /Flying J Travel Center #202.*favorite/);
  await expect(fav.locator('.stop-heart')).toHaveCount(1);
  await expect(page.locator('.stop-pin:not(.is-fav) .stop-heart')).toHaveCount(0);

  await fav.evaluate((el) => (el as HTMLButtonElement).click()); // may sit under the planner on a phone
  const pop = page.locator('.stop-popup');
  await expect(pop).toContainText('Flying J Travel Center #202');
  await expect(pop).toContainText('Favorite: filled up here once');
  await expect(pop).toContainText(/from the start, on the route/);
  expect(errors).toEqual([]);
});
