import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, waitForProfile } from './helpers';

const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';

async function open(page: Page, query = `?map&debug&r=${ROUTE}`): Promise<void> {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/${query}`);
}

test('phone: the sheet shows only the panel of the current mode', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await waitForProfile(page).catch(() => undefined);
  await expect(page.locator('.rp-route')).toHaveCount(2, { timeout: 15_000 });
  const menu = page.locator('.map-menu');
  for (const b of await menu.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // a phone's Map page has the same four views; Elevation puts the chart over the whole page (see graphfocus.spec.ts)
  await expect(menu.getByRole('button')).toHaveText(['Route', 'Elevation', 'Tolls', 'Live']);
  await expect(menu.locator('[data-mode="route"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.stats-strip .strip-cells')).toBeHidden();
  // Route: distance, time, tolls line, alternatives, Share / GPX; no chart
  await expect(page.locator('.route-summary')).toBeVisible();
  await expect(page.locator('.rs-big')).toContainText('870 mi');
  await expect(page.locator('.rs-sub')).toContainText(/Tolls|Pricing|unavailable/);
  // the fuel line: the truck model once its forecast is ready (no fill-ups here: assumed MPG until then, no price)
  await expect(page.locator('.rs-fuel-text')).toHaveText(/^Fuel: [\d,]+ gal$/);
  await expect(page.locator('.rs-fuel .rs-note')).toContainText(/Truck model at \d+ mph|mpg assumed/);
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
  await expect(page.locator('.pp-chart-wrap')).toBeHidden();

  await showMode(page, 'elevation'); // the Elevation page
  await expect(page.locator('.route-summary')).toBeHidden();
  await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  // graph only on a phone: no summary tiles, strip, overview or legends
  await expect(page.locator('.pp-tile', { hasText: 'Distance' })).toBeHidden();
  await expect(page.locator('.overview')).toBeHidden();

  await showMode(page, 'tolls');
  await expect(page.locator('.pp-chart-wrap')).toBeHidden();
  await expect(page.locator('.toll-row')).toBeVisible();

  await showMode(page, 'live');
  await expect(page.getByRole('button', { name: 'Simulate' })).toBeVisible();
  await expect(page.locator('.toll-row')).toBeHidden();

  // the choice is kept between visits
  await page.reload();
  await expect(menu.locator('[data-mode="live"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Simulate' })).toBeVisible();
  await showMode(page, 'route');
});

test('route mode: Export GPX still downloads', async ({ page }) => {
  await open(page);
  await expect(page.locator('.rp-route')).toHaveCount(2, { timeout: 15_000 });
  await showMode(page, 'route');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export GPX' }).click();
  expect((await download).suggestedFilename()).toBe('route.gpx');
});

test('iPad: menu and card in the side panel, the chart stays docked under the map in every mode', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await open(page);
  await waitForProfile(page);
  const side = page.locator('.side-panel');
  const menu = side.locator('.map-menu');
  await expect(menu).toBeVisible();
  const widths = (await menu.getByRole('button').all()).map(async (b) => Math.round((await b.boundingBox())!.width));
  expect(new Set(await Promise.all(widths)).size).toBe(1); // a 4-column segmented control
  for (const mode of ['route', 'elevation', 'tolls', 'live'] as const) {
    await showMode(page, mode);
    await expect(side.locator(`.mode-card[data-mode="${mode}"]`)).toBeVisible();
    await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  }
  await showMode(page, 'elevation');
  await expect(side.locator('.pp-tile').first()).toBeVisible(); // summary + steep sections in the card, chart docked
});

// the Map opens on the live load's route; a route the user made is never replaced
const LIVE = {
  id: 'L1', loadNo: 'L1', broker: 'B', rate: 1000, weight: null, equipment: null, commodity: null,
  pickup: { when: '12-08-2026 08:00', address: '80 COUNTY RD JERSEY CITY, NJ 07097', zip: '07097' },
  delivery: { when: '12-10-2026 18:00', address: '2201 E COLLEGE AVE OAK CREEK, WI 53154', zip: '53154' },
  miles: { deadhead: 0, loaded: 870, total: 870 }, addedAt: '2026-12-08T15:00:00Z',
};
async function withLoads(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.addInitScript(() => {
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1'); // live navigation starts on its own during a live load
  });
  await page.route('https://load-board-bot.imuminov1-618.workers.dev/api/**', (r) => r.fulfill({
    contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' },
    body: JSON.stringify({ loads: [LIVE] }),
  }));
}

test('opening the Map during a live load puts that load\'s route on it, with the banner', async ({ page }) => {
  await withLoads(page);
  await open(page, '?tab=map&debug');
  await expect.poll(() => page.evaluate(() => window.__store!.get().waypoints.length), { timeout: 20_000 }).toBe(2);
  expect(await page.evaluate(() => window.__store!.get().routeSource)).toEqual({ kind: 'load', loadId: 'L1' });
  // a phone starts live navigation in the Elevation view, which covers the map: wait for it, then go back to the map
  // with the view chips that stay over the graph
  if (await page.evaluate(() => matchMedia('(max-width: 600px)').matches)) {
    await expect(page.locator('#app')).toHaveClass(/graph-focus/, { timeout: 30_000 });
    await page.locator('.map-menu [data-mode="route"]').click();
    await expect(page.locator('#app')).not.toHaveClass(/graph-focus/);
  }
  const banner = page.locator('.live-load-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Live load's route, loaded for you");
  await expect(banner.locator('.load-live')).toHaveText('LIVE');
  await banner.getByRole('link', { name: 'Load' }).click();
  await expect(page.locator('.ns-page[data-page="weeks"]')).toBeVisible();
});

test('reload during a live load: its route replaces the restored one and live navigation starts', async ({ page, context }) => {
  await withLoads(page);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 40.7357, longitude: -74.1724 });
  // the address a reload carries: the last route (?r=…)
  await open(page, `?map&debug&r=${ROUTE.replace('-87.90650,43.03500', '-80.00000,40.00000')}`);
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource), { timeout: 20_000 }).toEqual({ kind: 'load', loadId: 'L1' });
  await expect.poll(() => page.evaluate(() => window.__store!.get().liveMode), { timeout: 30_000 }).toBe('gps');
  const wps = await page.evaluate(() => window.__store!.get().waypoints.map((w) => w.lngLat));
  expect(wps).toHaveLength(2);
  expect(wps[1]![0]).not.toBeCloseTo(-80, 1);
  // a phone shows the Map's Elevation view (the chart, full screen); a wider screen the Live view (map and chart)
  if (await page.evaluate(() => matchMedia('(max-width: 600px)').matches)) {
    await expect(page.locator('#app')).toHaveAttribute('data-tab', 'map');
    await expect(page.locator('#app')).toHaveClass(/graph-focus/);
  }
  else expect(await page.evaluate(() => window.__store!.get().mapMode)).toBe('live');
});

test('a route the user makes after start is not replaced by the live load', async ({ page }) => {
  await withLoads(page);
  await open(page, '?tab=map&debug');
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource), { timeout: 20_000 }).toEqual({ kind: 'load', loadId: 'L1' });
  await page.evaluate(() => {
    const s = window.__store!;
    const [a, b] = s.get().waypoints;
    s.set({ routeSource: { kind: 'user' }, waypoints: [b!, a!] });
  });
  // leave the Map and come back: the route the user made stays
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ep:go', { detail: 'money' })));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ep:go', { detail: 'map' })));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__store!.get().routeSource)).toEqual({ kind: 'user' });
  await expect(page.locator('.live-load-banner')).toBeHidden();
});
