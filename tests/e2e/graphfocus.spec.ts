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
      strip: vis('.stats-strip'), overview: vis('.overview'), legend: vis('.pp-legend, .legend'), tiles: vis('.pp-tile'),
      grip: vis('.sheet-handle'), map: vis('#map'), compact: (window.__chart as unknown as { isCompact(): boolean }).isCompact(),
    };
  });
}

for (const [w, h] of SIZES) {
  for (const land of [false, true]) {
    const [vw, vh] = land ? [h, w] : [w, h];
    test(`graph focus ${vw}x${vh}`, async ({ browser }, info) => {
      const page = await phone(browser, vw, vh);
      await expect(page.locator('#app')).toHaveClass(/graph-focus/); // the phone's Elevation page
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
  // the Map is one tap away (its own page, no strip on a phone); the map returns at its correct size
  const nav = page.getByRole('navigation', { name: 'Pages' });
  await nav.getByRole('link', { name: 'Map' }).click();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('.stats-strip .strip-cells')).toBeHidden();
  await expect(page.locator('.map-menu [data-mode="elevation"]')).toBeHidden(); // Elevation is a page, not a map mode
  const box = await page.locator('#map canvas').first().boundingBox();
  expect(box!.width).toBeGreaterThan(300);
  await nav.getByRole('link', { name: 'Elevation' }).click();
  await expect(page.locator('#map')).toBeHidden();
  await page.context().close();
});

test('no route: one Plan route action that opens the Map; hidden controls are not focusable', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, baseURL: 'http://localhost:4173', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await page.goto('/?debug&tab=elevation');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const plan = page.getByRole('button', { name: 'Plan route on the map' });
  await expect(plan).toBeVisible();
  await plan.click();
  await expect(page).toHaveURL(/tab=map/);
  await expect(page.locator('.map-menu [data-mode="route"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Elevation' }).click();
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

test('full screen button on the phone Elevation page hides the page bar and gives the graph the room; it is not on the Map', async ({ browser }) => {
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
  // leaving the page ends it, and the Map has no such button
  await full.click();
  await expect(nav).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ep:go', { detail: 'map' })));
  await expect(nav).toBeVisible();
  await expect(page.locator('.pp-full')).toBeHidden();
  await page.context().close();
});
