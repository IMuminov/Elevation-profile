import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, waitForProfile } from './helpers';

const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';

async function open(page: Page, query = `?map&debug&r=${ROUTE}`): Promise<void> {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/${query}`);
}

test('phone: Route is the map with the route card, Elevation the chart with its card; tolls are part of Route', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await waitForProfile(page).catch(() => undefined);
  const card = page.locator('.route-card');
  await expect(card.locator('.hh-side')).toHaveCount(2, { timeout: 15_000 });
  const menu = page.locator('.map-menu');
  for (const b of await menu.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // two views, the same on every screen; Elevation puts the chart on top of the page (see graphfocus.spec.ts)
  await expect(menu.getByRole('button')).toHaveText(['Route', 'Elevation']);
  await expect(menu.locator('[data-mode="route"]')).toHaveAttribute('aria-pressed', 'true');
  // Route: two routes head to head (weather, tolls + fuel, time, distance, climb); no chart, no driving bar while planning
  await expect(card.locator('.rc-hero')).toBeHidden();
  await expect(card.locator('.hh-row .hh-k')).toHaveText(['Weather', 'Tolls + fuel', 'Time', 'Distance', 'Climb']);
  await expect(card.locator('.hh-row[data-factor="miles"] .hh-main').first()).toContainText('870 mi');
  await expect(card.locator('.hh-row[data-factor="cost"] .hh-cell').first()).toContainText(/\$[\d,]+/);
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
  await expect(page.locator('.pp-chart-wrap')).toBeHidden();
  await expect(page.locator('.drive-bar')).toBeHidden();
  await expect(card.getByRole('button', { name: 'Start driving' })).toBeVisible();

  // the tolls of the route open from the same card, as a sheet
  await card.getByRole('button', { name: /Tolls on this route/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Tolls on this route' });
  await expect(sheet.locator('.toll-details')).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();

  await showMode(page, 'elevation'); // the Elevation view
  await expect(card).toBeHidden();
  await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  const elev = page.locator('.elev-card');
  await expect(elev.locator('.ec-fig-l')).toHaveText(['Total climb', 'Total descent', 'Highest point', 'Steepest']);

  // the Elevation row on the route card is the other way in
  await showMode(page, 'route');
  await card.locator('.rc-row-elev').click();
  await expect(menu.locator('[data-mode="elevation"]')).toHaveAttribute('aria-pressed', 'true');

  // the choice is kept between visits
  await page.reload();
  await expect(menu.locator('[data-mode="elevation"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  await showMode(page, 'route');
});

test('a view saved by an older build (Tolls or Live) opens on Route', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ep:settings:v1', JSON.stringify({ mapMode: 'tolls' })));
  await open(page);
  await expect(page.locator('.map-menu [data-mode="route"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.route-card .hh-side')).toHaveCount(2, { timeout: 15_000 });
});

test('route mode: Export GPX still downloads', async ({ page }) => {
  await open(page);
  await expect(page.locator('.hh-side')).toHaveCount(2, { timeout: 15_000 });
  await showMode(page, 'route');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export GPX' }).click();
  expect((await download).suggestedFilename()).toBe('route.gpx');
});

test('iPad: switch and card in the side panel; the chart sits under the map in Route and takes the map\'s place in Elevation', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await open(page);
  await waitForProfile(page);
  const side = page.locator('.side-panel');
  const menu = side.locator('.map-menu');
  await expect(menu).toBeVisible();
  const widths = (await menu.getByRole('button').all()).map(async (b) => Math.round((await b.boundingBox())!.width));
  expect(new Set(await Promise.all(widths)).size).toBe(1); // two equal halves
  for (const mode of ['route', 'elevation'] as const) {
    await showMode(page, mode);
    await expect(side.locator(`.mode-card[data-mode="${mode}"]`)).toBeVisible();
    await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  }
  const chartH = async (): Promise<number> => (await page.locator('.pp-chart').boundingBox())!.height;
  const tall = await chartH();
  await expect(side.locator('.ec-fig').first()).toBeVisible(); // the four figures and the steep grades, in the card
  await showMode(page, 'route');
  await expect.poll(chartH).toBeLessThan(tall * 0.7); // a band under the map
  const map = (await page.locator('#map').boundingBox())!;
  const panel = (await page.locator('.profile-panel').boundingBox())!;
  expect(panel.y).toBeGreaterThanOrEqual(map.y + 200); // the map keeps most of the height
});

// the Map opens on the live load's route; a route the user made is never replaced
const LIVE = {
  id: 'L1', loadNo: 'L1', broker: 'B', rate: 1000, weight: null, equipment: null, commodity: null,
  pickup: { when: '12-08-2026 08:00', address: '100 TEST RD JERSEY CITY, NJ 07097', zip: '07097' },
  delivery: { when: '12-10-2026 18:00', address: '500 E SAMPLE AVE OAK CREEK, WI 53154', zip: '53154' },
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
  // no position: the app cannot tell whether the truck is still at the pickup, so it waits for Start driving
  await expect(page.locator('.route-card .rc-drive')).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('off');
  await expect(page.locator('#app')).not.toHaveClass(/graph-focus/);
  const banner = page.locator('.live-load-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Live load's route, loaded for you");
  await expect(banner.locator('.load-live')).toHaveText('LIVE');
  await banner.getByRole('link', { name: 'Load' }).click();
  await expect(page.locator('.ns-page[data-page="weeks"]')).toBeVisible();
});

test('reload during a live load, away from the pickup: its route replaces the restored one and live navigation starts', async ({ page, context }) => {
  await withLoads(page);
  await context.grantPermissions(['geolocation']);
  // on the way, about 60 miles west of the pickup (made-up position)
  await context.setGeolocation({ latitude: 40.6, longitude: -75.35 });
  // the address a reload carries: the last route (?r=…)
  await open(page, `?map&debug&r=${ROUTE.replace('-87.90650,43.03500', '-80.00000,40.00000')}`);
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource), { timeout: 20_000 }).toEqual({ kind: 'load', loadId: 'L1' });
  await expect.poll(() => page.evaluate(() => window.__store!.get().liveMode), { timeout: 30_000 }).toBe('gps');
  const wps = await page.evaluate(() => window.__store!.get().waypoints.map((w) => w.lngLat));
  expect(wps).toHaveLength(2);
  expect(wps[1]![0]).not.toBeCloseTo(-80, 1);
  // a phone shows the Map's Elevation view (the chart on top); a wider screen keeps its view (map and chart together).
  // Either way the driving bar is there.
  if (await page.evaluate(() => matchMedia('(max-width: 600px)').matches)) {
    await expect(page.locator('#app')).toHaveAttribute('data-tab', 'map');
    await expect(page.locator('#app')).toHaveClass(/graph-focus/);
  }
  await expect(page.locator('.drive-bar')).toBeVisible();
  await expect(page.locator('.drive-bar .db-cell[data-key="grade"] .db-num')).toHaveText(/\d/);
});

test('reload during a live load, near the pickup: the app waits for Start driving and shows the whole trip', async ({ page, context }) => {
  await withLoads(page);
  await context.grantPermissions(['geolocation']);
  // a few miles from the pickup (made-up position): still planning
  await context.setGeolocation({ latitude: 40.7357, longitude: -74.1724 });
  await open(page, '?map&debug');
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource), { timeout: 20_000 }).toEqual({ kind: 'load', loadId: 'L1' });
  await waitForProfile(page);
  const drive = page.locator('.route-card .rc-drive');
  await expect(drive).toBeEnabled({ timeout: 30_000 });
  await expect(drive).toContainText('Start driving');
  // the position check takes a moment: give it time, then it must still be planning
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('off');
  await expect(page.locator('.drive-bar')).toBeHidden();
  await expect(page.locator('#app')).not.toHaveClass(/graph-focus/);
  // the map shows the whole trip, not the truck up close
  const view = await page.evaluate(() => {
    const m = window.__map!;
    const r = window.__store!.get().routes;
    const b = m.getBounds();
    const all = r.flatMap((x) => x.coordinates);
    return { zoom: m.getZoom(), inside: all.filter(([x, y]) => b.contains([x, y])).length / all.length };
  });
  expect(view.zoom).toBeLessThan(9);
  expect(view.inside).toBeGreaterThan(0.95);
  // the button starts it
  await drive.click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().liveMode)).toBe('gps');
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
