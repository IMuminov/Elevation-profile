import { expect, test } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

test('profile is computed for the active route (mocked network)', async ({ page }) => {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?debug');
  await page.waitForFunction(() => window.__map?.isStyleLoaded());
  await page.evaluate(() => {
    const s = window.__store!;
    const wp = (id: string, lngLat: [number, number], label: string) => ({ id, lngLat, label });
    const start = wp('a', [-74.1724, 40.7357], 'Newark');
    const end = wp('b', [-87.9065, 43.035], 'Milwaukee');
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  });
  await expect(page.locator('.rp-profile')).toContainText('Climb', { timeout: 30_000 });
  const st = await page.evaluate(() => window.__store!.get().profile!.stats);
  // flat 300 m fixture tiles → no climbing, elevation 300 m everywhere
  expect(st.maxElev).toBeCloseTo(300, 0);
  expect(st.ascent).toBeLessThan(1);
});

test('@network Newark → Milwaukee profile (real OSRM + tiles)', async ({ page }) => {
  test.skip(!process.env.E2E_NETWORK, 'set E2E_NETWORK=1');
  test.setTimeout(240_000);
  await page.goto('/?debug');
  await page.waitForFunction(() => window.__map?.isStyleLoaded());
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
