import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, waitForProfile } from './helpers';

// The speed limit sign while driving: on the map (top-right, under its buttons) and on the elevation graph; on a wide
// screen with both on show, only the graph's. The current speed shows in the sign's foot. The mocked trace_attributes posts 105 km/h (65 mph) along the whole
// route; the simulator drives at 60 mph.
const A: [number, number] = [-74.1724, 40.7357];
const B: [number, number] = [-87.9065, 43.035];

async function drive(page: Page): Promise<void> {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.evaluate(([a, b]) => {
    const s = window.__store!;
    s.set({ terrain: { ...s.get().terrain, enabled3d: false } });
    const start = { id: 'a', lngLat: a as [number, number], label: 'Newark, New Jersey' };
    const end = { id: 'b', lngLat: b as [number, number], label: 'Milwaukee, Wisconsin' };
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  }, [A, B]);
  await waitForProfile(page);
  await showMode(page, 'live');
  await page.getByRole('button', { name: 'Simulate' }).click();
  await page.getByRole('button', { name: 'I understand' }).click();
}

/** Replace the route's limits: one span over the whole route, or none. */
const setLimits = (page: Page, kmh: number | null, truck = false) =>
  page.evaluate(([k, t]) => {
    const s = window.__store!.get();
    window.__store!.set({ speedLimits: { route: s.routes[s.activeRouteIndex], spans: k === null ? [] : [{ fromM: 0, toM: 1e9, kmh: k, truck: t }], status: 'ready' } });
  }, [kmh, truck] as const);

/** The sign lets taps through (pointer-events: none): hit-test it with them on, to see that nothing covers it. */
const uncovered = (page: Page, sel: string) =>
  page.evaluate((q) => {
    const el = document.querySelector<HTMLElement>(q)!;
    const r = el.getBoundingClientRect();
    el.style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(q) != null;
    el.style.pointerEvents = '';
    return hit;
  }, sel);

test.describe('speed limit sign', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are set in each test; run once');

  test('phone: on the map, red when over, "?" where the limit is unknown, and on the graph', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await drive(page);
    const mapSign = page.locator('.sl-map');
    await expect(mapSign).toHaveAttribute('aria-label', /^Speed limit 65 mph, your speed \d+ mph$/, { timeout: 15_000 });
    await expect(mapSign).toHaveAttribute('data-over', 'false');
    // the current speed in the sign's foot
    await expect(mapSign.locator('.sl-cur')).toHaveText(/^\d+$/);
    await expect(mapSign.locator('.sl-cur-unit')).toHaveText('mph');
    expect(await uncovered(page, '.sl-map')).toBe(true);
    // 20 % smaller on a phone than it was (72 px)
    const w = (await mapSign.boundingBox())!.width;
    expect(w).toBeGreaterThanOrEqual(56);
    expect(w).toBeLessThanOrEqual(60);
    await page.screenshot({ path: 'tests/e2e/shots/speedlimit-map-phone.png' });

    // 55 mph posted, 60 mph driven: red
    await setLimits(page, 89);
    await expect(mapSign).toHaveAttribute('aria-label', /^Speed limit 55 mph, your speed \d+ mph, you are over it$/);
    await expect(mapSign).toHaveCSS('background-color', 'rgb(213, 0, 0)');
    await page.screenshot({ path: 'tests/e2e/shots/speedlimit-over-phone.png' });

    // the road's truck limit (OSM maxspeed:hgv): "TRUCK LIMIT"
    await setLimits(page, 89, true);
    await expect(mapSign).toHaveAttribute('aria-label', /^Truck speed limit 55 mph, your speed \d+ mph, you are over it$/);
    await expect(mapSign.locator('.sl-top')).toHaveText('TRUCKLIMIT');

    // no posted limit on this road: the sign stays, with a question mark
    await setLimits(page, null);
    await expect(mapSign).toHaveAttribute('aria-label', /^Speed limit unknown: not on the map, your speed \d+ mph$/);
    await expect(mapSign.locator('.sl-num')).toHaveText('?');
    await page.screenshot({ path: 'tests/e2e/shots/speedlimit-unknown-phone.png' });

    await setLimits(page, 89);
    await showMode(page, 'elevation');
    const chartSign = page.locator('.sl-chart');
    await expect(chartSign).toHaveAttribute('data-over', 'true');
    expect(await uncovered(page, '.sl-chart')).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/speedlimit-graph-phone.png' });

    // stopping live navigation hides it
    await page.evaluate(() => window.__store!.set({ liveMode: 'off' }));
    await expect(chartSign).toBeHidden();
  });

  test('iPad: one sign only, on the graph, while the map and the graph are both on show; the map\'s when the graph is folded', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1180, height: 820 });
    await drive(page);
    await page.evaluate(() => window.__store!.set({ elevationExpanded: false })); // map and graph side by side
    const chartSign = page.locator('.sl-chart');
    const mapSign = page.locator('.sl-map');
    await expect(chartSign).toHaveAttribute('aria-label', /^Speed limit 65 mph, your speed \d+ mph$/, { timeout: 15_000 });
    await expect(mapSign).toBeHidden();
    expect((await chartSign.boundingBox())!.width).toBeGreaterThanOrEqual(86);
    await page.screenshot({ path: 'tests/e2e/shots/speedlimit-map-ipad.png' });

    // no graph on screen (here: its panel hidden): the map's sign takes over
    await page.evaluate(() => { document.querySelector<HTMLElement>('.profile-panel')!.style.display = 'none'; window.dispatchEvent(new Event('resize')); });
    await expect(mapSign).toBeVisible();
    await expect(chartSign).toBeHidden();
    expect(await uncovered(page, '.sl-map')).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/speedlimit-map-only-ipad.png' });

    // the full-size graph
    await page.evaluate(() => { document.querySelector<HTMLElement>('.profile-panel')!.style.display = ''; });
    await page.evaluate(() => window.__store!.set({ elevationExpanded: true }));
    await setLimits(page, 89);
    await expect(chartSign).toHaveAttribute('data-over', 'true');
    await expect(mapSign).toBeHidden();
    await page.screenshot({ path: 'tests/e2e/shots/speedlimit-graph-ipad.png' });
  });
});
