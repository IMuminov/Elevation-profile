import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, startDriving, waitForProfile } from './helpers';

// Compare routes, head to head (src/ui/headToHead.ts): the best route for the driver against one other, row by row in
// the driver's order. The mocked routes (helpers.ts) are made up.
const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';

test('the best route is compared with another, row by row in the driver’s order, with one sentence', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/?map&debug&r=${ROUTE}`);
  await waitForProfile(page);
  const card = page.locator('.route-card');
  const hh = card.locator('.hh');
  await expect(hh.locator('.hh-side')).toHaveCount(2, { timeout: 15_000 });
  await expect(hh.locator('.hh-side').first().locator('.hh-tag')).toHaveText('Best for you');
  // the rows: weather, time, money, distance, climb
  await expect(hh.locator('.hh-row .hh-k')).toHaveText(['Weather', 'Time', 'Tolls + fuel', 'Distance', 'Climb']);
  await expect(hh.locator('.hh-verdict strong')).toHaveText(/^(Take .+\.|These two are about the same\. Either one is a good choice\.)$/);
  // the climb of the other route is measured too
  await expect(hh.locator('.hh-row[data-factor="climb"] .hh-main')).toHaveText([/^↑ [\d,]+ ft/, /^↑ [\d,]+ ft/], { timeout: 20_000 });
  // tapping a side shows that route on the map and names it on the Start button
  const other = hh.locator('.hh-side').nth(1);
  const name = (await other.locator('.hh-name').textContent())!;
  const otherIndex = await page.evaluate((n) => window.__store!.get().routes.findIndex((r) => (r.summary ?? '').length > 0 && n.startsWith(r.summary!)), name);
  await other.click();
  await expect(card.locator('.hh-side').nth(1)).toHaveAttribute('aria-pressed', 'true');
  if (otherIndex >= 0) await expect.poll(() => page.evaluate(() => window.__store!.get().activeRouteIndex)).toBe(otherIndex);
  await expect(card.locator('.rc-drive')).toHaveText(`Start driving on ${name}`);
  // touch targets (measured in one step: the card is drawn again as the forecast and the climbs come in)
  const heights = await card.evaluate((el) => [...el.querySelectorAll('.hh-side, .rc-drive')].map((b) => b.getBoundingClientRect().height));
  expect(heights.length).toBe(3);
  for (const ht of heights) expect(ht).toBeGreaterThanOrEqual(44);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `tests/e2e/shots/compare-${test.info().project.name}.png` });
});

test('iPad and computer: the chart under the map folds away while planning, is remembered, and comes back for driving', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the band under the map is the wide layout; a phone has no band');
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/?map&debug&r=${ROUTE}`);
  await waitForProfile(page);
  const chart = page.locator('.profile-panel .pp-chart-wrap');
  const fold = page.locator('.profile-panel .pp-fold');
  const mapH = () => page.locator('#map').evaluate((e) => e.getBoundingClientRect().height);
  await expect(chart).toBeVisible();
  await expect(fold).toHaveText('Hide');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  const before = await mapH();
  await fold.click();
  await expect(chart).toBeHidden();
  await expect(fold).toHaveText('Show');
  // the map takes the room; the band keeps its one line with the climb
  await expect.poll(mapH).toBeGreaterThan(before + 150);
  await expect(page.locator('.profile-panel .pp-sub')).toHaveText(/^▲ [\d,]+ ft · ▼ [\d,]+ ft$/);
  expect((await fold.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // remembered after a reload
  await page.goto(`/?map&debug&r=${ROUTE}`);
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready', null, { timeout: 30_000 });
  await expect(chart).toBeHidden();
  // the Elevation view always shows it, drawn
  await showMode(page, 'elevation');
  await expect(chart).toBeVisible();
  await expect(chart.locator('canvas').first()).toBeVisible();
  await showMode(page, 'route');
  await expect(chart).toBeHidden();
  await page.screenshot({ path: 'tests/e2e/shots/chart-folded-desktop-chromium.png' });
  // driving brings it back
  await startDriving(page, [-74.1724, 40.7357]);
  await expect(chart).toBeVisible();
  await expect(chart.locator('canvas').first()).toBeVisible();
  await expect(fold).toHaveText('Hide');
});
