import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, waitForProfile } from './helpers';

// The speed limit sign while driving: on the map (top-right, under its buttons) and on the elevation graph.
// The mocked trace_attributes posts 105 km/h (65 mph) along the whole route; the simulator drives at 60 mph.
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

const VIEWS = [['phone', { width: 390, height: 844 }], ['ipad', { width: 1180, height: 820 }]] as const;
for (const [name, viewport] of VIEWS) {
  test(`speed limit sign on the map and the graph (${name}); red when over`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'sizes are set here; run once');
    test.slow();
    await page.setViewportSize(viewport);
    await drive(page);
    await page.evaluate(() => window.__store!.set({ elevationExpanded: false })); // the map, not the full-size graph
    const mapSign = page.locator('.sl-map');
    await expect(mapSign).toBeVisible({ timeout: 15_000 });
    await expect(mapSign).toHaveAttribute('aria-label', 'Speed limit 65 mph');
    await expect(mapSign).toHaveAttribute('data-over', 'false');
    // nothing covers it (side panel, live sheet, legend)
    const sign = (await mapSign.boundingBox())!;
    const onTop = await page.evaluate(([x, y]) => {
      const el = document.querySelector<HTMLElement>('.sl-map')!;
      el.style.pointerEvents = 'auto'; // the sign lets taps through; hit-test it for this check only
      const hit = document.elementFromPoint(x!, y!)?.closest('.sl-map') != null;
      el.style.pointerEvents = '';
      return hit;
    }, [sign.x + sign.width / 2, sign.y + sign.height / 2]);
    expect(onTop).toBe(true);
    expect(sign.width).toBeGreaterThanOrEqual(name === 'phone' ? 70 : 86);
    await page.screenshot({ path: `tests/e2e/shots/speedlimit-map-${name}.png` });

    // 55 mph posted, 60 mph driven: red
    await page.evaluate(() => {
      const s = window.__store!.get();
      window.__store!.set({ speedLimits: { route: s.routes[s.activeRouteIndex], spans: [{ fromM: 0, toM: 1e9, kmh: 89 }] } });
    });
    await expect(mapSign).toHaveAttribute('data-over', 'true');
    await expect(mapSign).toHaveAttribute('aria-label', 'Speed limit 55 mph, you are over it');
    await expect(mapSign).toHaveCSS('background-color', 'rgb(213, 0, 0)');

    await showMode(page, 'elevation');
    const chartSign = page.locator('.sl-chart');
    await expect(chartSign).toBeVisible();
    await expect(chartSign).toHaveAttribute('data-over', 'true');
    await page.screenshot({ path: `tests/e2e/shots/speedlimit-graph-${name}.png` });

    // stopping live navigation hides both
    await page.evaluate(() => window.__store!.set({ liveMode: 'off' }));
    await expect(chartSign).toBeHidden();
  });
}
