import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile } from './helpers';

// the mocked forecast (helpers.ts): every place cloudy at 2 °C, snowing from 18:00 to 20:00 UTC on 2026-12-09, the road
// freezing after it: black ice, the worst hazard, leads
const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';

test('each route in Compare routes shows its weather; the sheet puts the routes side by side and can switch route', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  const forecastCalls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('api.open-meteo.com') && r.url().includes('hourly')) forecastCalls.push(r.url()); });
  await page.goto(`/?map&debug&r=${ROUTE}`);
  await waitForProfile(page);
  const card = page.locator('.route-card');
  const routes = card.locator('.rc-route');
  await expect(routes).toHaveCount(2, { timeout: 15_000 });

  // a weather line under each route: the worst on the way, with the place and the time the truck is there
  for (const r of await routes.all()) await expect(r.locator('.rc-route-wx')).toContainText(/^Black ice likely · .+ · [A-Z][a-z]{2} \d\d:\d\d$/, { timeout: 15_000 });
  await expect(routes.first().locator('.rc-route-wx')).toHaveAttribute('data-hazard', 'ice');

  // one row opens the comparison: a column per route, the selected one marked, leaving now
  await card.getByRole('button', { name: /Weather on each route/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Weather on each route' });
  await expect(sheet.locator('.wx-lead')).toContainText('Leaving now, with the rest breaks.');
  const cols = sheet.locator('.wx-col');
  await expect(cols).toHaveCount(2);
  await expect(cols.first()).toHaveAttribute('data-selected', 'true');
  await expect(cols.first().locator('.rc-badge')).toHaveText('Selected');
  await expect(cols.first().locator('.wx-col-detail')).toContainText(/Black ice at \d+ places? · snow at \d+ place/);
  // the places along it, each with the time the truck is there and its forecast
  const places = cols.first().locator('.wx-place');
  expect(await places.count()).toBeGreaterThan(2);
  await expect(places.first().locator('.wx-place-time')).toHaveText(/^[A-Z][a-z]{2} \d\d:\d\d$/);
  await expect(places.first().locator('.wx-place-wx')).toContainText('2°');
  await expect(cols.first().locator('.wx-place[data-hazard="snow"], .wx-place[data-hazard="ice"]').first()).toBeVisible();
  // both routes side by side on any screen: the second column starts beside the first
  // (measured in one step: the sheet is refreshed as the place names come in)
  const boxes = () => sheet.evaluate((el) => [...el.querySelectorAll('.wx-col')].map((c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }));
  await expect.poll(async () => { const [a, b] = await boxes(); return a && b ? Math.abs(a.y - b.y) : 99; }).toBeLessThan(2); // once the sheet is up
  const [a, b] = await boxes();
  expect(b!.x).toBeGreaterThan(a!.x + a!.w - 1);

  // "Use this route" picks the other route; the sheet follows
  const use = cols.nth(1).getByRole('button', { name: 'Use this route' });
  await expect.poll(() => use.evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await use.click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().activeRouteIndex)).toBe(1);
  await expect(sheet.locator('.wx-col').nth(1)).toHaveAttribute('data-selected', 'true');
  await expect(sheet.locator('.wx-col').first().getByRole('button', { name: 'Use this route' })).toBeVisible();
  // one forecast call for both routes
  expect(forecastCalls.length).toBeLessThanOrEqual(2);
  await page.screenshot({ path: `tests/e2e/shots/route-weather-${test.info().project.name}.png` });
});
