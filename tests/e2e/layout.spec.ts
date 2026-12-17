import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile, showMode } from './helpers';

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

test('layout: sheet on mobile, side panel + dock on desktop', async ({ page }, info) => {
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
    // the Route view (the default): map and chart side by side
    const dock = (await page.locator('.profile-panel').boundingBox())!;
    const vp = page.viewportSize()!;
    const strip = (await page.locator('.stats-strip').boundingBox())!;
    expect(Math.abs(dock.y + dock.height - strip.y)).toBeLessThan(2); // docked right above the stats strip
    // the strip ends the map page, right above the room of the floating pages pill (nav.css)
    const app = (await page.locator('#app').boundingBox())!;
    expect(strip.y + strip.height).toBeGreaterThan(app.y + app.height - 2);
    expect(app.y + app.height).toBeGreaterThan(vp.height - 100);
    const side = (await page.locator('.side-panel').boundingBox())!;
    expect(dock.x).toBeGreaterThanOrEqual(side.x + side.width - 2);
    const map = (await page.locator('#map').boundingBox())!;
    expect(Math.abs(map.x + map.width - dock.x)).toBeLessThan(2); // map on the left, chart on the right
    expect(Math.abs(map.y + map.height - strip.y)).toBeLessThan(2);
    // drag the divider left: the chart grows, the map shrinks, and they stay edge to edge
    const handle = page.getByRole('separator', { name: 'Resize map and elevation profile' });
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 - 150, hb.y + hb.height / 2, { steps: 5 });
    await page.mouse.up();
    const dock2 = (await page.locator('.profile-panel').boundingBox())!;
    const map2 = (await page.locator('#map').boundingBox())!;
    expect(dock2.width).toBeGreaterThan(dock.width + 100);
    expect(Math.abs(map2.x + map2.width - dock2.x)).toBeLessThan(2);
    await handle.focus();
    await page.keyboard.press('Enter'); // reset to an even split
    await expect.poll(async () => (await page.locator('.profile-panel').boundingBox())!.width).toBeCloseTo(dock.width, 0);
  }
});

test('units switch updates labels without reload', async ({ page }) => {
  await setup(page);
  await setRoute(page);
  await showMode(page, 'elevation');
  await expect(page.locator('.pp-tile', { hasText: 'Distance' })).toContainText('mi');
  await page.evaluate(() => window.__store!.set({ units: 'metric' }));
  await showMode(page, 'elevation');
  await expect(page.locator('.pp-tile', { hasText: 'Distance' })).toContainText('km');
  await showMode(page, 'elevation');
  await expect(page.locator('.pp-tile', { hasText: 'Distance' })).not.toContainText(' mi');
});

test('no serious axe violations on the main page', async ({ page }) => {
  await setup(page);
  await setRoute(page);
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
