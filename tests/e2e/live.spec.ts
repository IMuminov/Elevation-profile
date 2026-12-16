import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile, showMode } from './helpers';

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

test('simulator drives the route and the ahead panel updates', async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showMode(page, 'live');
  await page.getByRole('button', { name: 'Simulate' }).click();
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByLabel('Simulation speed').selectOption('60');
  await showMode(page, 'live');
  await expect(page.locator('.ahead-card').first()).toContainText('ft', { timeout: 15_000 });
  const d1 = await page.evaluate(() => window.__store!.get().progress?.distanceAlong ?? 0);
  await expect
    .poll(() => page.evaluate(() => window.__store!.get().progress?.distanceAlong ?? 0))
    .toBeGreaterThan(d1 + 1000);
  const st = await page.evaluate(() => window.__store!.get());
  expect(st.liveMode).toBe('sim');
  expect(st.progress!.offRoute).toBe(false);
  expect(st.lookahead).not.toBeNull();
  await showMode(page, 'live');
  await expect(page.locator('.ahead-card').nth(2)).toContainText(/steep|No steep/i);
  const hasMe = await page.evaluate(() => window.__map!.getSource('me') != null);
  expect(hasMe).toBe(true);

  // detour → off-route banner
  await page.getByLabel('Detour').check();
  await expect(page.locator('.ahead-banner')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.ahead-banner')).toContainText('Off route');
  await page.getByLabel('Detour').uncheck();
  await expect(page.locator('.ahead-banner')).toBeHidden({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('off');
  expect(await page.evaluate(() => window.__store!.get().progress)).toBeNull();
  // The simulator must never create a departure candidate or a real driver profile.
  expect(await page.evaluate(async () => {
    const names = (await indexedDB.databases()).map(db => db.name);
    return { owner: localStorage.getItem('ep:loads-auth'), departure: names.includes('ep-departure-forecasts'),
      prefs: Object.keys(localStorage).filter(k => k.startsWith('history:')) };
  })).toEqual({ owner: null, departure: false, prefs: [] });
  expect(errors).toEqual([]);
});

test('GPS: snaps to the route; off it, a new route is found from here while the profile stays on screen', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  const at = (t: number, dLat = 0, dLng = 0) => ({
    latitude: A[1] + (B[1] - A[1]) * t + dLat,
    longitude: A[0] + (B[0] - A[0]) * t + dLng,
  });
  await context.setGeolocation(at(0.3));
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1'));
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('valhalla1.openstreetmap.de')) asked.push(r.url());
  });
  await setup(page);
  await showMode(page, 'live');
  await page.locator('.live-controls').getByRole('button', { name: 'Start driving' }).click();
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
