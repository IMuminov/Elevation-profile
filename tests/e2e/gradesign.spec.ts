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

const LABEL = /^(Uphill grade|Downhill grade|Road level, grade) \d+ percent, your speed \d+ mph$/;

test.describe('grade sign', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are set in each test; run once');

  test('phone: the grade and the speed on the map, a dash where it is not known, none on the graph', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await drive(page);
    const mapSign = page.locator('.gs-map');
    await expect(mapSign).toHaveAttribute('data-state', 'grade', { timeout: 15_000 });
    await expect(mapSign).toHaveAttribute('aria-label', LABEL);
    await expect(mapSign.locator('.gs-num')).toHaveText(/^\d+$/);
    await expect(mapSign).toHaveText(/^\d+$/);
    expect(await uncovered(page, '.gs-map')).toBe(true);
    // 20 % smaller on a phone than the old sign 
    const w = (await mapSign.boundingBox())!.width;
    expect(w).toBeGreaterThanOrEqual(50);
    expect(w).toBeLessThanOrEqual(54);
    await page.screenshot({ path: 'tests/e2e/shots/gradesign-map-phone.png' });

    // the grade follows the lookahead (what the strip shows)
    const shown = await mapSign.locator('.gs-num').textContent();
    const now = await page.evaluate(() => Math.abs(window.__store!.get().lookahead!.currentGrade));
    expect(Math.abs(Number(shown) - now)).toBeLessThan(1.5);

    // no elevation at the truck: the sign stays, with a dash
    // Read both fields on the same render before the next simulator position restores the grade.
    const missing = await mapSign.evaluate(async (el) => {
      window.__store!.set({ lookahead: null });
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      return [el.getAttribute('data-state'), el.querySelector('.gs-num')?.textContent];
    });
    expect(missing).toEqual(['unknown', '–']);

    // the elevation graph has no sign of its own (owner request, 2026-12-16)
    await showMode(page, 'elevation');
    await expect(page.locator('.pp-chart-wrap')).toBeVisible();
    await expect(page.locator('.pp-chart-wrap .gs-sign')).toHaveCount(0);
    await page.screenshot({ path: 'tests/e2e/shots/gradesign-graph-phone.png' });

    // stopping live navigation hides the map's sign
    await showMode(page, 'route');
    await page.evaluate(() => window.__store!.set({ liveMode: 'off' }));
    await expect(mapSign).toBeHidden();
  });

  test('iPad: the sign on the map while the map and the graph are both on show; none on the graph', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1180, height: 820 });
    await drive(page);
    await page.evaluate(() => window.__store!.set({ mapMode: 'route' })); // map and graph side by side
    const mapSign = page.locator('.gs-map');
    await expect(mapSign).toHaveAttribute('data-state', 'grade', { timeout: 15_000 });
    expect((await mapSign.boundingBox())!.width).toBeGreaterThanOrEqual(74);
    expect(await uncovered(page, '.gs-map')).toBe(true);
    await expect(page.locator('.pp-chart-wrap .gs-sign')).toHaveCount(0);
    await page.screenshot({ path: 'tests/e2e/shots/gradesign-map-ipad.png' });
  });
});
