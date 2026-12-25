import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile } from './helpers';

// the mocked forecast (helpers.ts): every place cloudy at 2 °C, snowing from 18:00 to 20:00 UTC on 2026-12-09, the road
// freezing after it: black ice, the worst hazard, leads
const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';

test('Compare routes shows each route\'s weather head to head; the sheet puts the routes side by side and can switch route', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  const forecastCalls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('api.open-meteo.com') && r.url().includes('hourly')) forecastCalls.push(r.url()); });
  await page.goto(`/?map&debug&r=${ROUTE}`);
  await waitForProfile(page);
  const card = page.locator('.route-card');
  await expect(card.locator('.hh-side')).toHaveCount(2, { timeout: 15_000 });

  // the weather row first: the worst on each route, with the place and the time the truck is there
  const wx = card.locator('.hh-row[data-factor="weather"] .hh-cell');
  for (const c of await wx.all()) {
    await expect(c.locator('.hh-main')).toContainText('Black ice likely', { timeout: 15_000 });
    await expect(c.locator('.hh-sub')).toHaveText(/^.+ · [A-Z][a-z]{2} \d\d:\d\d$/);
  }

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

  // one forecast call for both routes (counted before switching: the Weather screen then loads the selected route's)
  expect(forecastCalls.length).toBeLessThanOrEqual(2);
  // "Use this route" picks the other route; the sheet follows
  const use = cols.nth(1).getByRole('button', { name: 'Use this route' });
  await expect.poll(() => use.evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await use.click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().activeRouteIndex)).toBe(1);
  await expect(sheet.locator('.wx-col').nth(1)).toHaveAttribute('data-selected', 'true');
  await expect(sheet.locator('.wx-col').first().getByRole('button', { name: 'Use this route' })).toBeVisible();
  await page.screenshot({ path: `tests/e2e/shots/route-weather-${test.info().project.name}.png` });
});

test('Leave: a later start moves the weather, the arrival and the times on the way; Now puts them back', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/?map&debug&r=${ROUTE}`);
  await waitForProfile(page);
  const card = page.locator('.route-card');
  await expect(card.locator('.hh-side')).toHaveCount(2, { timeout: 15_000 });
  const weather = card.locator('.hh-row[data-factor="weather"] .hh-cell').first();
  await expect(weather.locator('.hh-main')).toContainText('Black ice likely', { timeout: 15_000 });
  const time = card.locator('.hh-row[data-factor="time"] .hh-sub').first();
  await expect(time).toHaveText(/driving \+ breaks · there [A-Z][a-z]{2} \d\d:\d\d$/);
  const arriveNow = await time.textContent();
  const wxNow = await weather.locator('.hh-sub').textContent();

  const leave = card.getByLabel('Leave', { exact: true });
  await leave.fill('2026-12-10T06:00');
  await leave.dispatchEvent('change');
  await expect(card.locator('.rc-leave .rc-note')).toHaveText('Weather, arrival, tolls and fuel are worked out for this time.');
  await expect(time).not.toHaveText(arriveNow!);
  await expect(weather.locator('.hh-main')).not.toHaveText('Checking…');
  await expect(weather.locator('.hh-sub')).not.toHaveText(wxNow!);
  for (const el of await card.locator('.rc-leave :is(input, button)').all()) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await card.locator('.rc-leave').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `tests/e2e/shots/leave-time-${test.info().project.name}.png` });
  await card.getByRole('button', { name: /Weather on each route/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Weather on each route' });
  await expect(sheet.locator('.wx-lead')).toContainText('Leaving Thu 06:00');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await card.getByRole('button', { name: 'Now', exact: true }).click();
  await expect(leave).toHaveValue('');
  await expect(card.locator('.rc-leave .rc-note')).toContainText('Leaving now');
});
