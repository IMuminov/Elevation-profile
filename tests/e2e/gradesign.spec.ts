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

const LABEL = /^(Uphill grade|Downhill grade|Road level, grade) \d+(\.\d)? percent, your speed \d+ mph$/;

test.describe('grade sign', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are set in each test; run once');

  test('phone: the grade and the speed on the map, a dash where it is not known, and on the graph', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await drive(page);
    const mapSign = page.locator('.gs-map');
    await expect(mapSign).toHaveAttribute('data-state', 'grade', { timeout: 15_000 });
    await expect(mapSign).toHaveAttribute('aria-label', LABEL);
    await expect(mapSign.locator('.gs-num')).toHaveText(/^\d+(\.\d)?$/);
    await expect(mapSign.locator('.gs-pct')).toHaveText('%');
    await expect(mapSign.locator('.gs-cur')).toHaveText(/^\d+$/);
    await expect(mapSign.locator('.gs-cur-unit')).toHaveText('mph');
    expect(await uncovered(page, '.gs-map')).toBe(true);
    // 20 % smaller on a phone than the old sign (72 px)
    const w = (await mapSign.boundingBox())!.width;
    expect(w).toBeGreaterThanOrEqual(56);
    expect(w).toBeLessThanOrEqual(60);
    // the number and its % sit inside the sign (not clipped)
    const fits = await page.evaluate(() => {
      const sign = document.querySelector<HTMLElement>('.gs-map')!.getBoundingClientRect();
      const row = document.querySelector<HTMLElement>('.gs-map .gs-row')!;
      return row.scrollWidth <= row.clientWidth + 1 && row.getBoundingClientRect().right <= sign.right && row.getBoundingClientRect().left >= sign.left;
    });
    expect(fits).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/gradesign-map-phone.png' });

    // the grade follows the lookahead (what the strip shows)
    const shown = await mapSign.locator('.gs-num').textContent();
    const now = await page.evaluate(() => Math.abs(window.__store!.get().lookahead!.currentGrade));
    expect(Math.abs(Number(shown) - now)).toBeLessThan(1.5);

    // no elevation at the truck: the sign stays, with a dash
    await page.evaluate(() => window.__store!.set({ lookahead: null }));
    await expect(mapSign).toHaveAttribute('data-state', 'unknown');
    await expect(mapSign.locator('.gs-num')).toHaveText('–');

    await showMode(page, 'elevation');
    const chartSign = page.locator('.gs-chart');
    await expect(chartSign).toBeVisible();
    expect(await uncovered(page, '.gs-chart')).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/gradesign-graph-phone.png' });

    // stopping live navigation hides it
    await page.evaluate(() => window.__store!.set({ liveMode: 'off' }));
    await expect(chartSign).toBeHidden();
  });

  test('iPad: one sign only, on the graph, while the map and the graph are both on show; the map\'s when the graph is folded', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1180, height: 820 });
    await drive(page);
    await page.evaluate(() => window.__store!.set({ elevationExpanded: false })); // map and graph side by side
    const chartSign = page.locator('.gs-chart');
    const mapSign = page.locator('.gs-map');
    await expect(chartSign).toHaveAttribute('data-state', 'grade', { timeout: 15_000 });
    await expect(mapSign).toBeHidden();
    expect((await chartSign.boundingBox())!.width).toBeGreaterThanOrEqual(86);
    await page.screenshot({ path: 'tests/e2e/shots/gradesign-map-ipad.png' });

    // no graph on screen (here: its panel hidden): the map's sign takes over
    await page.evaluate(() => { document.querySelector<HTMLElement>('.profile-panel')!.style.display = 'none'; window.dispatchEvent(new Event('resize')); });
    await expect(mapSign).toBeVisible();
    await expect(chartSign).toBeHidden();
    expect(await uncovered(page, '.gs-map')).toBe(true);
    await page.screenshot({ path: 'tests/e2e/shots/gradesign-map-only-ipad.png' });
  });
});
