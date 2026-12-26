import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile, showMode, settled } from './helpers';

async function setup(page: Page): Promise<void> {
  await mockMapNetwork(page);
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) =>
    r.fulfill({
      path: 'tests/fixtures/tiles/terrarium-ramp.png',
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await mockGeocodeAndRoute(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
}

async function setRoute(page: Page): Promise<void> {
  await page.evaluate(() => {
    const s = window.__store!;
    const wp = (id: string, lngLat: [number, number], label: string) => ({ id, lngLat, label });
    const start = wp('a', [-74.1724, 40.7357], 'Newark, New Jersey');
    const end = wp('b', [-87.9065, 43.035], 'Milwaukee, Wisconsin');
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  });
  await waitForProfile(page);
}

test('layout: sheet on mobile, side panel + map with the chart band under it on desktop', async ({ page }, info) => {
  await setup(page);
  const mobile = info.project.name.startsWith('mobile');
  if (mobile) {
    const handle = page.locator('.sheet-handle');
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await setRoute(page);
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    const box = (await page.locator('.profile-panel').boundingBox())!;
    const vh = page.viewportSize()!.height;
    expect(box.y).toBeGreaterThan(vh * 0.3);
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2, hb.y - vh * 0.4, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => (await page.locator('.profile-panel').boundingBox())!.y)
      .toBeLessThan(box.y - 50);
  } else {
    await expect(page.locator('.side-panel')).toBeVisible();
    await setRoute(page);
    // the Route view (the default): side panel | map, with the elevation chart in a band under the map
    const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
    const vp = page.viewportSize()!;
    const app = await box('#app');
    const side = await box('.side-panel');
    await expect.poll(async () => { const m = await box('#map'), d = await box('.profile-panel'); return Math.abs(m.y + m.height - d.y); }).toBeLessThan(2);
    const dock = await box('.profile-panel');
    const map = await box('#map');
    await expect(page.locator('#app')).toHaveClass(/workspace/);
    // the band ends the map page, right above the room of the floating pages pill (nav.css)
    expect(Math.abs(dock.y + dock.height - (app.y + app.height))).toBeLessThan(2);
    expect(app.y + app.height).toBeGreaterThan(vp.height - 100);
    // map and band share the column right of the side panel, edge to edge with it and with each other
    expect(Math.abs(side.x + side.width - map.x)).toBeLessThan(2);
    expect(Math.abs(dock.x - map.x)).toBeLessThan(2);
    expect(Math.abs(dock.width - map.width)).toBeLessThan(2);
    expect(Math.abs(map.x + map.width - vp.width)).toBeLessThan(2);
    expect(Math.abs(map.y - app.y)).toBeLessThan(2);
    expect(map.height).toBeGreaterThan(200); // the band leaves a real map above it
    const chart = await box('.pp-chart');
    expect(chart.height).toBeGreaterThanOrEqual(200);
    expect(chart.y).toBeGreaterThanOrEqual(dock.y);
    expect(chart.y + chart.height).toBeLessThanOrEqual(dock.y + dock.height + 0.5);
    // the side panel holds the stops, the Route · Elevation switch and the Route card
    for (const sel of ['.route-panel', '.map-menu', '.route-card']) {
      const b = await box(`.side-panel ${sel}`);
      expect(b.x).toBeGreaterThanOrEqual(side.x);
      expect(b.x + b.width).toBeLessThanOrEqual(side.x + side.width + 0.5);
    }
    // Expand elevation (the same switch as Route · Elevation): the chart covers the map area, the side panel stays
    await page.getByRole('button', { name: 'Expand elevation' }).click();
    await expect(page.locator('.map-menu [data-mode="elevation"]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await box('.profile-panel')).height).toBeGreaterThan(dock.height + 100);
    const dock2 = await box('.profile-panel');
    expect(Math.abs(dock2.y - app.y)).toBeLessThan(2);
    expect(Math.abs(dock2.x - (side.x + side.width))).toBeLessThan(2);
    expect(Math.abs(dock2.x + dock2.width - vp.width)).toBeLessThan(2);
    expect(Math.abs(dock2.y + dock2.height - (app.y + app.height))).toBeLessThan(2);
    expect((await box('.pp-chart')).height).toBeGreaterThan(chart.height + 100);
    await expect(page.locator('.side-panel .elev-card')).toBeVisible();
    await expect(page.locator('.side-panel .route-card')).toBeHidden();
    // Show map: back to the band, the same size as before, the map edge to edge with it again
    await page.getByRole('button', { name: 'Show map' }).click();
    await expect.poll(async () => (await box('.profile-panel')).height).toBeCloseTo(dock.height, 0);
    await expect.poll(async () => { const m = await box('#map'), d = await box('.profile-panel'); return Math.abs(m.y + m.height - d.y); }).toBeLessThan(2);
    await expect.poll(() => page.evaluate(() => { const m = window.__map!.getCanvas(); return Math.abs(m.clientHeight - document.getElementById('map')!.clientHeight); })).toBeLessThan(2);
  }
});

test('units switch updates labels without reload', async ({ page }) => {
  await setup(page);
  await setRoute(page);
  // the Route card's miles (Compare routes' Distance row), the Elevation card's heights and places, the chart's span button
  const miles = page.locator('.route-card .hh-row[data-factor="miles"] .hh-main').first();
  await expect(miles).toBeVisible();
  await expect(miles).toHaveText(/\d mi( ✓)?$/);
  await showMode(page, 'elevation');
  const fig = (label: string) => page.locator('.elev-card .ec-fig', { hasText: label });
  await expect(fig('Total climb')).toBeVisible();
  await expect(fig('Total climb').locator('.ec-fig-v')).toHaveText(/\d ft$/);
  await expect(fig('Highest point').locator('.ec-fig-v')).toHaveText(/\d ft$/);
  await expect(fig('Highest point').locator('.ec-fig-s')).toHaveText(/^at mi \d/);
  await expect(page.locator('.pp-sub')).toContainText('ft');
  await page.evaluate(() => window.__store!.set({ units: 'metric' }));
  await expect(fig('Total climb').locator('.ec-fig-v')).toHaveText(/\d m$/);
  await expect(fig('Highest point').locator('.ec-fig-v')).toHaveText(/\d m$/);
  await expect(fig('Highest point').locator('.ec-fig-s')).toHaveText(/^at km \d/);
  await expect(page.locator('.elev-card')).not.toContainText(' ft');
  await expect(page.locator('.pp-sub')).not.toContainText('ft');
  await showMode(page, 'route');
  await expect(miles).toHaveText(/\d km( ✓)?$/);
});

test('no serious axe violations on the main page', async ({ page }) => {
  await setup(page);
  await setRoute(page);
  await settled(page);
  const res = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
});

test('offline banner appears', async ({ page, context }) => {
  await setup(page);
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.locator('.offline-banner')).toBeVisible();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.offline-banner')).toBeHidden();
});
