import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile, showMode } from './helpers';

async function setRoute(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const s = window.__store!;
    const wp = (id: string, lngLat: [number, number], label: string) => ({ id, lngLat, label });
    const start = wp('a', [-74.1724, 40.7357], 'Newark, New Jersey');
    const end = wp('b', [-87.9065, 43.035], 'Milwaukee, Wisconsin');
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  });
}

test('profile panel, chart, hover sync and window controls (mocked network)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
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
  await setRoute(page);

  const panel = page.locator('.profile-panel');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await waitForProfile(page);
  await showMode(page, 'elevation');
  // the four figures that matter, in feet and miles
  const figs = page.locator('.elev-card .ec-fig');
  await expect(figs).toHaveCount(4);
  await expect(figs.locator('.ec-fig-l')).toHaveText(['Total climb', 'Total descent', 'Highest point', 'Steepest']);
  await expect(figs.nth(0).locator('.ec-fig-v')).toHaveText(/^▲ [\d,]+ ft$/);
  await expect(figs.nth(2).locator('.ec-fig-s')).toHaveText(/^at mi \d+$/);
  await expect(page.locator('.pp-sub')).toHaveText(/^▲ [\d,]+ ft · ▼ [\d,]+ ft$/);
  await expect(page.locator('.pp-chart canvas')).toBeVisible();
  // one line of legend: the five steepness classes (shown where there is room: not on a phone)
  if (!(await page.evaluate(() => 'compact' in document.documentElement.dataset))) await expect(page.locator('.pp-legend .pp-chip')).toHaveCount(5);
  // G8: the strip along the bottom of the plot is painted in the signed grade tokens
  const strip = await page.evaluate(() => {
    const u = window.__chart!.u!;
    const ctx = u.ctx;
    const { left, top, width, height } = u.bbox;
    const y = top + height - 2 * devicePixelRatio;
    const hex = (x: number): string => { const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data; return `#${[d[0], d[1], d[2]].map((v) => v!.toString(16).padStart(2, '0')).join('')}`; };
    const tokens = ['--grade-climb', '--grade-climb-soft', '--grade-flat', '--grade-descent-soft', '--grade-descent'].map((t) => getComputedStyle(document.documentElement).getPropertyValue(t).trim().toLowerCase());
    const seen = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => hex(left + width * f));
    return { tokens, seen };
  });
  for (const c of strip.seen) expect(strip.tokens).toContain(c);

  // the selected route is a solid blue line with a contrasting casing (grade colours live in the chart)
  const paint = await page.evaluate(() => ({
    line: window.__map?.getPaintProperty('route-line', 'line-color'),
    casing: window.__map?.getPaintProperty('route-casing', 'line-color'),
  }));
  expect(paint.line).toBe('#1a73e8');
  expect(paint.casing).toBeTruthy();

  // hover on chart → store + hover-point feature
  const over = page.locator('.pp-chart .u-over');
  const box = (await over.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => window.__store!.get().hoverDistance)).not.toBeNull();
  await expect(page.locator('.chart-tip')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__map!.querySourceFeatures('hover-point').length), {
      timeout: 10_000,
    })
    .toBeGreaterThan(0);
  await page.mouse.move(5, 5);
  await expect.poll(() => page.evaluate(() => window.__store!.get().hoverDistance)).toBeNull();

  // window controls change the x scale
  const fullMax = await page.evaluate(() => window.__chart!.u!.scales.x!.max!);
  // one span button steps 3 → 10 → 100 → Trip → 3
  const span = page.locator('.pp-span');
  for (let i = 0; i < 5 && (await span.textContent()) !== '10 mi'; i++) await span.click();
  await expect(span).toHaveText('10 mi');
  await expect.poll(() => page.evaluate(() => window.__chart!.u!.scales.x!.max!)).toBeCloseTo(10, 0);
  expect(fullMax).toBeGreaterThan(100);
  await span.click();
  await expect(span).toHaveText('100 mi');
  for (let i = 0; i < 5 && (await span.textContent()) !== 'Trip'; i++) await span.click();
  await expect.poll(() => page.evaluate(() => window.__chart!.u!.scales.x!.max!)).toBeCloseTo(fullMax, 0);

  // metric units (Settings) reach the figures and the chart
  await page.evaluate(() => window.__store!.set({ units: 'metric' }));
  await expect(figs.nth(0).locator('.ec-fig-v')).toHaveText(/^▲ [\d,]+ m$/);
  await expect(figs.nth(2).locator('.ec-fig-s')).toHaveText(/^at km \d+$/);
  await expect(span).toHaveText('Trip');
  await expect.poll(() => page.evaluate(() => window.__chart!.u!.scales.x!.max!)).toBeGreaterThan(fullMax * 1.5);

  // a figure that is a place (the highest point) shows it on the chart
  await figs.nth(2).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().hoverDistance)).not.toBeNull();

  await page.screenshot({ path: 'test-results/profile-panel.png' });
  expect(errors).toEqual([]);
});

test('@network Newark → Milwaukee profile (real OSRM + tiles)', async ({ page }) => {
  test.skip(!process.env.E2E_NETWORK, 'set E2E_NETWORK=1');
  test.setTimeout(240_000);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.evaluate(() => {
    const s = window.__store!;
    const start = { id: 'a', lngLat: [-74.1724, 40.7357] as [number, number], label: 'Newark' };
    const end = { id: 'b', lngLat: [-87.9065, 43.035] as [number, number], label: 'Milwaukee' };
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  });
  await page.waitForFunction(() => window.__store!.get().profileStatus === 'ready', undefined, {
    timeout: 200_000,
  });
  const out = await page.evaluate(() => {
    const p = window.__store!.get().profile!;
    return {
      ...p.stats,
      points: p.points.length,
      climbs: p.climbs.length,
      steep: p.steepSections.length,
      z: p.demZoom,
    };
  });
  console.warn(JSON.stringify(out));
  const ft = out.maxElev / 0.3048;
  expect(ft).toBeGreaterThan(2000);
  expect(ft).toBeLessThan(2700);
});
