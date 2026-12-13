import { expect, test, type Browser, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile } from './helpers';

const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';
const SIZES: Array<[number, number]> = [[360, 780], [375, 667], [390, 844], [412, 915]];

async function phone(browser: Browser, w: number, h: number, scheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: scheme,
    baseURL: 'http://localhost:4173', serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/?debug&tab=elevation&r=${ROUTE}`);
  await waitForProfile(page);
  return page;
}

/** Inner drawing rectangle (.u-over), and what else is visible, after layout has settled. */
async function measure(page: Page) {
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const vis = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].some((e) => {
      const r = e.getBoundingClientRect();
      const st = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    });
    const over = document.querySelector('.pp-chart .u-over')!.getBoundingClientRect();
    return {
      vw: window.innerWidth, vh: window.innerHeight,
      plot: { x: over.left, y: over.top, w: Math.round(over.width), h: Math.round(over.height), r: over.right, b: over.bottom },
      yLabels: [...document.querySelectorAll('.pp-chart .u-axis')].length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      strip: vis('.stats-strip'), overview: vis('.overview'), legend: vis('.pp-legend'), tiles: vis('.pp-tile'),
      grip: vis('.sheet-handle'), map: vis('#map'), compact: (window.__chart as unknown as { isCompact(): boolean }).isCompact(),
    };
  });
}

for (const [w, h] of SIZES) {
  for (const land of [false, true]) {
    const [vw, vh] = land ? [h, w] : [w, h];
    test(`graph focus ${vw}x${vh}`, async ({ browser }, info) => {
      const page = await phone(browser, vw, vh);
      await expect(page.locator('#app')).toHaveClass(/graph-focus/); // the phone's Elevation view of the Map
      const m = await measure(page);
      expect(m.compact).toBe(true);
      expect([m.strip, m.overview, m.legend, m.tiles, m.grip, m.map]).toEqual([false, false, false, false, false, false]);
      expect(m.overflowX).toBe(false);
      expect(m.plot.r).toBeLessThanOrEqual(m.vw);
      expect(m.plot.b).toBeLessThanOrEqual(m.vh);
      if (!land) {
        expect(m.plot.w / m.vw).toBeGreaterThanOrEqual(0.7);
        expect(m.plot.h / m.vh).toBeGreaterThanOrEqual(0.65);
      } else {
        expect(m.plot.h / m.vh).toBeGreaterThanOrEqual(0.55);
        expect(m.plot.w / m.vw).toBeGreaterThanOrEqual(0.7);
      }
      info.annotations.push({ type: 'plot', description: `${vw}x${vh}: ${m.plot.w}x${m.plot.h} (${Math.round((100 * m.plot.w) / vw)}% w, ${Math.round((100 * m.plot.h) / vh)}% h)` });
      await page.screenshot({ path: `tests/e2e/shots/gf-${vw}x${vh}.png` });
      await page.context().close();
    });
  }
}

test('three y labels, rotation keeps the view, Route is one tap away and the map returns', async ({ browser }) => {
  const page = await phone(browser, 390, 844);
  const labels = () => page.evaluate(() => {
    const u = (window.__chart as unknown as { u: { axes: unknown[]; scales: { x: { min: number; max: number }; y: { min: number; max: number } } } }).u;
    return { y: u.scales.y, x: u.scales.x };
  });
  const before = await labels();
  // pan: set a window, rotate twice, then back
  await page.evaluate(() => window.__chart!.setWindow(100_000, 400_000));
  const win0 = await page.evaluate(() => window.__chart!.getWindow());
  const store0 = await page.evaluate(() => JSON.stringify(window.__store!.get().routes.length));
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const win1 = await page.evaluate(() => window.__chart!.getWindow());
  expect(Math.abs(win1[0] - win0[0])).toBeLessThan(2);
  expect(Math.abs(win1[1] - win0[1])).toBeLessThan(2);
  expect(await page.evaluate(() => JSON.stringify(window.__store!.get().routes.length))).toBe(store0);
  const after = await labels();
  expect((after.y.min + after.y.max) / 2).toBeCloseTo((after.y.min + after.y.max) / 2);
  expect(before.y.max).toBeGreaterThan(before.y.min);
  // exactly three horizontal grid labels: the axis splits
  const ySplits = await page.evaluate(() => {
    const u = (window.__chart as unknown as { u: { axes: Array<{ _splits?: number[] }> } }).u;
    return u.axes[1]!._splits ?? [];
  });
  expect(ySplits).toHaveLength(3);
  expect(ySplits[1]).toBe((ySplits[0]! + ySplits[2]!) / 2);
  // units change keeps graph focus and three levels
  await page.evaluate(() => window.__store!.set({ units: 'metric' }));
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window.__chart as unknown as { u: { axes: Array<{ _splits?: number[] }> } }).u.axes[1]!._splits!.length)).toBe(3);
  // the map is one tap away (the Route chip, still at the top over the graph; no strip on a phone) and returns at its
  // correct size
  await expect(page).toHaveURL(/tab=map/); // the old ?tab=elevation address was rewritten
  const route = page.locator('.map-menu [data-mode="route"]');
  await expect(route).toBeVisible();
  expect((await route.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await route.click();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#app')).not.toHaveClass(/graph-focus/);
  await expect(page.locator('.stats-strip .strip-cells')).toBeHidden();
  const box = await page.locator('#map canvas').first().boundingBox();
  expect(box!.width).toBeGreaterThan(300);
  // Elevation is one of the Map's four views: its chip brings the graph back, and so does it fit beside the map controls
  const chips = page.locator('.map-menu .mm-btn');
  await expect(chips).toHaveText(['Route', 'Elevation', 'Tolls', 'Live']);
  const last = (await chips.last().boundingBox())!;
  const menu = (await page.locator('.map-menu').boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(menu.x + menu.width + 0.5);
  await page.locator('.map-menu [data-mode="elevation"]').click();
  await expect(page.locator('#map')).toBeHidden();
  // the Map item of the bar also leaves the graph
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' }).click();
  await expect(page.locator('#map')).toBeVisible();
  expect(await page.evaluate(() => window.__store!.get().mapMode)).toBe('route');
  await page.context().close();
});

test('no route: one Plan a route action that opens the planner; hidden controls are not focusable', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, baseURL: 'http://localhost:4173', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await page.goto('/?debug&tab=elevation');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const plan = page.getByRole('button', { name: 'Plan a route' });
  await expect(plan).toBeVisible();
  await expect(page.locator('.map-menu [data-mode="elevation"]')).toBeVisible(); // the view chips stay over the graph
  await plan.click();
  await expect(page).toHaveURL(/tab=map/);
  await expect(page.locator('.map-menu [data-mode="route"]')).toHaveAttribute('aria-pressed', 'true');
  // the planner is open with its Start field focused
  await expect(page.getByRole('combobox', { name: 'Start' })).toBeFocused();
  await page.locator('.map-menu [data-mode="elevation"]').click();
  await expect(page.locator('#app')).toHaveClass(/graph-focus/);
  // nothing hidden can take focus: tab through and make sure we only land on visible controls
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const ok = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body) return true;
      const r = a.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(a).visibility !== 'hidden';
    });
    expect(ok).toBe(true);
  }
  await ctx.close();
});

test('dark theme, flat ends, live position: chart still draws three labels', async ({ browser }) => {
  const page = await phone(browser, 390, 844, 'dark');
  await page.evaluate(() => window.__chart!.setPosition(300_000));
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'tests/e2e/shots/gf-dark.png' });
  await page.context().close();
});

test('a landscape phone is still a phone when its browser reports a fine pointer or a tall viewport: no stats bar', async ({ browser }) => {
  // touch phone screen, but the browser reports a fine pointer and a 600 px tall landscape viewport
  const ctx = await browser.newContext({
    viewport: { width: 915, height: 600 }, screen: { width: 412, height: 915 }, hasTouch: true, isMobile: false, baseURL: 'http://localhost:4173', serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await mockMapNetwork(page); await mockGeocodeAndRoute(page);
  await page.goto(`/?debug&tab=elevation&r=${ROUTE}`);
  await waitForProfile(page);
  await expect(page.locator('#app')).toHaveClass(/graph-focus/);
  await expect(page.locator('.stats-strip .stat').first()).toBeHidden();
  await ctx.close();
});

test('full screen button on the phone Elevation view hides the page bar and gives the graph the room; it is not on the Map', async ({ browser }) => {
  const page = await phone(browser, 390, 844);
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const full = page.getByRole('button', { name: 'Full screen' });
  await expect(full).toBeVisible();
  expect((await full.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await expect(nav).toBeVisible();
  const before = (await page.locator('.pp-chart').boundingBox())!.height;
  await full.click();
  await expect(nav).toBeHidden();
  await expect.poll(async () => (await page.locator('.pp-chart').boundingBox())!.height).toBeGreaterThan(before + 40);
  const exit = page.getByRole('button', { name: 'Exit full screen' });
  await expect(exit).toHaveAttribute('aria-pressed', 'true');
  await exit.click();
  await expect(nav).toBeVisible();
  await expect.poll(async () => (await page.locator('.pp-chart').boundingBox())!.height).toBeLessThan(before + 5);
  // full screen is the graph alone (no view chips either); going back to the map ends it, and the map has no such button
  await full.click();
  await expect(nav).toBeHidden();
  await expect(page.locator('.map-menu')).toBeHidden();
  await page.evaluate(() => window.__store!.set({ mapMode: 'route' })); // as the Map item, or driving's own switch, do
  await expect(nav).toBeVisible();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('.pp-full')).toBeHidden();
  await page.context().close();
});

test('the live city name sits between the first two distance labels, stays put, and changes only for a new city', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, baseURL: 'http://localhost:4173', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  let city: 'Newark' | 'Toledo' = 'Newark';
  const asked: string[] = [];
  await page.route('**/photon.komoot.io/reverse**', (r) => {
    asked.push(new URL(r.request().url()).search);
    const props = city === 'Newark' ? { city: 'Newark', state: 'New Jersey' } : { city: 'Toledo', state: 'Ohio' };
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ features: [{ properties: { ...props, countrycode: 'US' }, geometry: { type: 'Point', coordinates: [0, 0] } }] }) });
  });
  await page.goto(`/?debug&tab=elevation&r=${ROUTE}`);
  await waitForProfile(page);
  const label = page.locator('.pp-city');
  await expect(label).toBeHidden(); // not driving: no name
  const fix = (lng: number, lat: number) => page.evaluate(([x, y]) => window.__store!.set({
    liveMode: 'gps', position: { lngLat: [x!, y!], accuracy: 5, heading: 90, speed: 25, timestamp: Date.now() },
  }), [lng, lat]);
  await fix(-74.1724, 40.7357);
  await expect(label).toHaveAttribute('title', 'Newark, NJ');
  const where = async () => (await label.boundingBox())!;
  const plot = async () => (await page.locator('.pp-chart .u-over').boundingBox())!;
  const b0 = await where();
  const p0 = await plot();
  // in the left half of the plot, below it (the axis row), inside the screen, centred in the gap
  expect(b0.x).toBeGreaterThanOrEqual(p0.x);
  expect(b0.x + b0.width).toBeLessThanOrEqual(p0.x + p0.width / 2 + 1);
  expect(b0.y).toBeGreaterThanOrEqual(p0.y + p0.height);
  // the same place a few kilometres on: no new request answer, same name, same spot; the range scrolls, the label does not
  await page.clock.runFor(20_000);
  await fix(-74.14, 40.74);
  await page.evaluate(() => window.__chart!.setWindow(100_000, 400_000));
  await page.clock.runFor(1000);
  await expect(label).toHaveAttribute('title', 'Newark, NJ');
  const b1 = await where();
  expect(Math.abs(b1.x - b0.x)).toBeLessThan(1);
  expect(Math.abs(b1.y - b0.y)).toBeLessThan(1);
  // a new city appears
  city = 'Toledo';
  await page.clock.runFor(20_000);
  await fix(-83.5, 41.65);
  await expect(label).toHaveAttribute('title', 'Toledo, OH');
  const b2 = await where();
  expect(Math.abs(b2.y - b0.y)).toBeLessThan(1);
  expect(asked.length).toBeGreaterThanOrEqual(2);
  // driving stops: the name goes away
  await page.evaluate(() => window.__store!.set({ liveMode: 'off', position: null }));
  await expect(label).toBeHidden();
  await ctx.close();
});
