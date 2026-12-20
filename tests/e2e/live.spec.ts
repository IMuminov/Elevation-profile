import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, startDriving, waitForProfile } from './helpers';

const A: [number, number] = [-74.1724, 40.7357];
const B: [number, number] = [-87.9065, 43.035];

async function setup(page: Page) {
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
  await page.evaluate(
    ([a, b]) => {
      const s = window.__store!;
      // 3D terrain is irrelevant here; with software WebGL on a 2-vCPU runner the follow camera over it can
      // starve the page so badly that a click is never delivered
      s.set({ terrain: { ...s.get().terrain, enabled3d: false } });
      const start = { id: 'a', lngLat: a as [number, number], label: 'Newark, New Jersey' };
      const end = { id: 'b', lngLat: b as [number, number], label: 'Milwaukee, Wisconsin' };
      s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
    },
    [A, B],
  );
  await waitForProfile(page);
}

/** A place `t` of the way along the straight line from A to B (the mocked route follows it closely enough). */
const at = (t: number, dLat = 0, dLng = 0) => ({
  latitude: A[1] + (B[1] - A[1]) * t + dLat,
  longitude: A[0] + (B[0] - A[0]) * t + dLng,
  accuracy: 10,
});

test('driving: the bar shows miles to go, elevation, grade and the next steep grade, follows the truck, and Stop ends it', async ({ page, context }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const bar = page.locator('.drive-bar');
  await expect(bar).toBeHidden(); // planning shows no empty driving figures
  await expect(page.getByRole('button', { name: 'Simulate' })).toHaveCount(0);
  await startDriving(page, [at(0.3).longitude, at(0.3).latitude]);
  await expect(bar).toBeVisible();
  const num = (key: string) => bar.locator(`.db-cell[data-key="${key}"] .db-num`);
  await expect(num('left')).toHaveText(/^[\d,]+$/, { timeout: 15_000 });
  await expect(num('elev')).toHaveText(/ft$/);
  await expect(num('grade')).toHaveText(/%$/);
  await expect(bar.locator('.db-cell[data-key="next"]')).toContainText(/climb|descent|No steep/i);
  const st = await page.evaluate(() => window.__store!.get());
  expect(st.liveMode).toBe('gps');
  expect(st.progress!.offRoute).toBe(false);
  expect(st.lookahead).not.toBeNull();
  expect(await page.evaluate(() => window.__map!.getSource('me') != null)).toBe(true);

  // the truck moves on: fewer miles to go
  const left1 = Number((await num('left').textContent())!.replace(/,/g, ''));
  const d1 = st.progress!.distanceAlong;
  await context.setGeolocation(at(0.4));
  await expect.poll(() => page.evaluate(() => window.__store!.get().progress?.distanceAlong ?? 0), { timeout: 15_000 }).toBeGreaterThan(d1 + 50_000);
  await expect.poll(async () => Number((await num('left').textContent())!.replace(/,/g, ''))).toBeLessThan(left1 - 30);

  // leaving the route: the bar says so while the new route is on its way (the answer is held back here to see it)
  await page.route('**/valhalla1.openstreetmap.de/**', async (r) => {
    await new Promise((done) => setTimeout(done, 4000));
    await r.fallback();
  });
  await expect(async () => {
    await context.setGeolocation(at(0.4, 0.05, Math.floor(Math.random() * 1000) * 1e-5));
    await page.waitForTimeout(500);
    await expect(bar.locator('.db-off')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 30_000 });
  await expect(bar.locator('.db-off')).toContainText(/^Off route · [\d.,]+ mi away/);
  await expect(bar.locator('.db-off')).toContainText('finding a new route');
  // and the notice goes once the new route from here has come
  await expect.poll(() => page.evaluate(() => window.__store!.get().waypoints[0]?.label), { timeout: 30_000 }).toBe('My location');
  await expect(bar.locator('.db-off')).toBeHidden({ timeout: 15_000 });
  await expect(bar).toBeVisible();

  await bar.getByRole('button', { name: 'Stop' }).click();
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('off');
  expect(await page.evaluate(() => window.__store!.get().progress)).toBeNull();
  await expect(bar).toBeHidden();
  expect(errors).toEqual([]);
});

test('GPS: snaps to the route; off it, a new route is found from here while the profile stays on screen', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(at(0.3));
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1'));
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('valhalla1.openstreetmap.de')) asked.push(r.url());
  });
  await setup(page);
  await showMode(page, 'route');
  await page.locator('.route-card').getByRole('button', { name: 'Start driving' }).click();
  await expect
    .poll(() => page.evaluate(() => window.__store!.get().progress !== null), { timeout: 20_000 })
    .toBe(true);
  const prog = await page.evaluate(() => window.__store!.get().progress!);
  expect(prog.offRoute).toBe(false);
  expect(prog.distanceAlong).toBeGreaterThan(200_000);
  expect(prog.distanceAlong).toBeLessThan(600_000);
  const routed = asked.length;
  // from here on the elevation profile must never go blank and live GPS must never stop
  await page.evaluate(() => {
    const w = window as unknown as { __blank: number };
    w.__blank = 0;
    window.__store!.subscribe(['profile', 'liveMode'], (s) => {
      if (!s.profile || s.liveMode !== 'gps') w.__blank++;
    });
  });

  // ~5.5 km off the route: after 3 far fixes the app asks for a new route from here by itself
  await expect(async () => {
    const n = Math.floor(Math.random() * 1000);
    await context.setGeolocation(at(0.3, 0.05, n * 1e-5));
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__store!.get().waypoints[0]?.label)).toBe('My location');
  }).toPass({ timeout: 30_000 });
  const s = await page.evaluate(() => {
    const st = window.__store!.get();
    return { live: st.liveMode, profile: st.profile !== null, n: st.waypoints.length, end: st.waypoints.at(-1)!.lngLat, blank: (window as unknown as { __blank: number }).__blank };
  });
  expect(s).toMatchObject({ live: 'gps', profile: true, n: 2, end: B, blank: 0 });
  expect(asked.length).toBe(routed + 1); // one request: the route panel does not route the same stops again
  const locs = (JSON.parse(new URL(asked.at(-1)!).searchParams.get('json')!) as { locations: Array<{ lat: number }> }).locations;
  expect(locs[0]!.lat).toBeCloseTo(at(0.3).latitude + 0.05, 2);
  await expect(page.getByPlaceholder('Start (address, place, or lat, lng)')).toHaveValue('My location');
});
