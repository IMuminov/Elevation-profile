import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, waitForProfile } from './helpers';

// The next-turn sign while driving: on the map (top-right, under its buttons) and on the elevation graph; on a wide
// screen with both on show, only the graph's. The turns are put on the mocked route ahead of the simulated truck.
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
  await page.waitForFunction(() => window.__store!.get().progress !== null);
}

/** Puts turns on the active route, `aheadM` meters past the truck; none = the route has no turn data. */
const setTurns = (page: Page, turns: Array<{ aheadM: number; kind: string; road?: string; exit?: string }> | null) =>
  page.evaluate((ts) => {
    const s = window.__store!.get();
    const route = s.routes[s.activeRouteIndex]!;
    const at = s.progress!.distanceAlong;
    if (ts) route.turns = ts.map(({ aheadM, ...t }) => ({ ...t, atM: at + aheadM })) as typeof route.turns;
    else delete route.turns;
    window.__store!.set({ units: s.units === 'imperial' ? 'metric' : 'imperial' });
    window.__store!.set({ units: s.units });
  }, turns);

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

test.describe('next-turn sign', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are set in each test; run once');

  test('phone: the next turn on the map with distance, words and road; the speed in its foot; on the graph too', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await drive(page);
    await setTurns(page, [{ aheadM: 3000, kind: 'left', road: 'Washington Street' }, { aheadM: 40_000, kind: 'exit-right', exit: '34A', road: 'NJ 15 South' }]);
    const mapSign = page.locator('.nt-map');
    await expect(mapSign).toHaveAttribute('data-turn', 'left', { timeout: 15_000 });
    await expect(mapSign.locator('.nt-words')).toHaveText('Turn left');
    await expect(mapSign.locator('.nt-road')).toHaveText('Washington Street');
    await expect(mapSign.locator('.nt-dist')).toHaveText(/^\d\.\d mi$/);
    await expect(mapSign.locator('.nt-cur')).toHaveText(/^\d+$/);
    await expect(mapSign.locator('.nt-cur-unit')).toHaveText('mph');
    await expect(mapSign).toHaveAttribute('aria-label', /^In \d\.\d mi: Turn left, Washington Street\. Your speed \d+ mph$/);
    expect(await uncovered(page, '.nt-map')).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/nextturn-map-phone.png' });

    // once that turn is passed, the next one
    await setTurns(page, [{ aheadM: -100, kind: 'left', road: 'Washington Street' }, { aheadM: 700, kind: 'exit-right', exit: '34A', road: 'NJ 15 South' }]);
    await expect(mapSign).toHaveAttribute('data-turn', 'exit-right');
    await expect(mapSign.locator('.nt-road')).toHaveText('Exit 34A · NJ 15 South');
    await page.screenshot({ path: 'tests/e2e/shots/nextturn-exit-phone.png' });

    // a route with no turn data (OSRM, GPX)
    await setTurns(page, null);
    await expect(mapSign).toHaveAttribute('data-state', 'none');
    await expect(mapSign.locator('.nt-words')).toHaveText('No turn info for this route');

    await setTurns(page, [{ aheadM: 200, kind: 'uturn-left', road: 'Main Street' }]);
    await showMode(page, 'elevation');
    const chartSign = page.locator('.nt-chart');
    await expect(chartSign).toHaveAttribute('data-turn', 'uturn-left');
    await expect(chartSign.locator('.nt-dist')).toHaveText(/ ft$/);
    expect(await uncovered(page, '.nt-chart')).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/nextturn-graph-phone.png' });

    // stopping live navigation hides it
    await page.evaluate(() => window.__store!.set({ liveMode: 'off' }));
    await expect(chartSign).toBeHidden();
  });

  test('iPad: one sign only, on the graph, while the map and the graph are both on show; the map\'s when the graph is folded', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1180, height: 820 });
    await drive(page);
    await setTurns(page, [{ aheadM: 5000, kind: 'keep-left', road: 'I 80 West' }]);
    await page.evaluate(() => window.__store!.set({ elevationExpanded: false })); // map and graph side by side
    const chartSign = page.locator('.nt-chart');
    const mapSign = page.locator('.nt-map');
    await expect(chartSign).toHaveAttribute('data-turn', 'keep-left', { timeout: 15_000 });
    await expect(mapSign).toBeHidden();
    await page.screenshot({ path: 'tests/e2e/shots/nextturn-map-ipad.png' });

    // no graph on screen (here: its panel hidden): the map's sign takes over
    await page.evaluate(() => { document.querySelector<HTMLElement>('.profile-panel')!.style.display = 'none'; window.dispatchEvent(new Event('resize')); });
    await expect(mapSign).toBeVisible();
    await expect(chartSign).toBeHidden();
    expect(await uncovered(page, '.nt-map')).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/nextturn-map-only-ipad.png' });
  });
});
