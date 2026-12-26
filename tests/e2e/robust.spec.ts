import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, startDriving, waitForProfile } from './helpers';

const A: [number, number] = [-74.1724, 40.7357];
const B: [number, number] = [-87.9065, 43.035];

async function base(page: Page): Promise<void> {
  await mockMapNetwork(page);
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) =>
    r.fulfill({
      path: 'tests/fixtures/tiles/terrarium-ramp.png',
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await mockGeocodeAndRoute(page);
}

async function open(page: Page): Promise<void> {
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
}

async function setRoute(page: Page, b: [number, number] = B): Promise<void> {
  await page.evaluate(
    ([a, e]) => {
      const s = window.__store!;
      const start = { id: 'a', lngLat: a as [number, number], label: 'Start' };
      const end = { id: `b${Math.random()}`, lngLat: e as [number, number], label: 'End' };
      s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
    },
    [A, b],
  );
}

test('routing 500 shows a toast, UI stays usable and Route retries', async ({ page }) => {
  await base(page);
  let calls = 0;
  const ok = (await import('node:fs')).readFileSync('tests/fixtures/valhalla-trip.json', 'utf8');
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => {
    calls++;
    return calls <= 1
      ? r.fulfill({ status: 500, body: 'boom', headers: { 'access-control-allow-origin': '*' } })
      : r.fulfill({
          body: ok,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
        });
  });
  // the car router stands in when the truck router is down: here it is down too
  await page.route('**/router.project-osrm.org/**', (r) => r.fulfill({ status: 500, body: 'boom', headers: { 'access-control-allow-origin': '*' } }));
  await open(page);
  await setRoute(page);
  await expect(page.locator('.toast-error').first()).toBeVisible({ timeout: 20_000 });
  // the planner says so under the stops and offers Try again
  await expect(page.locator('.rp-failed')).toContainText('No route found');
  await page.locator('.rp-failed').getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.rp-failed')).toBeHidden();
  await waitForProfile(page);
});

test('unroutable points give a friendly "No route found"', async ({ page }) => {
  await base(page);
  await page.route('**/valhalla1.openstreetmap.de/**', (r) =>
    r.fulfill({
      status: 200,
      json: { code: 'NoRoute', message: 'Impossible route' },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await open(page);
  await setRoute(page);
  await expect(page.locator('.toast-error', { hasText: /no driving route/i })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator('.search-box, .sb').first()).toBeVisible();
});

test('partly missing terrain tiles still build a profile and warn', async ({ page }) => {
  await base(page);
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) => {
    const x = Number(new URL(r.request().url()).pathname.split('/').at(-2));
    return x % 2 === 0
      ? r.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } })
      : r.fulfill({
          path: 'tests/fixtures/tiles/terrarium-ramp.png',
          contentType: 'image/png',
          headers: { 'access-control-allow-origin': '*' },
        });
  });
  await open(page);
  await setRoute(page);
  await waitForProfile(page);
  await expect(page.locator('.toast', { hasText: /Elevation data missing/ })).toBeVisible();
});

test('rapid destination changes only produce the final route', async ({ page }) => {
  await base(page);
  let calls = 0;
  const ok = (await import('node:fs')).readFileSync('tests/fixtures/valhalla-trip.json', 'utf8');
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => {
    calls++;
    return r.fulfill({
      body: ok,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  await open(page);
  for (let i = 0; i < 5; i++) await setRoute(page, [B[0] + i * 0.01, B[1]]);
  await waitForProfile(page);
  expect(calls).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => window.__store!.get().routes.length)).toBeGreaterThan(0);
});

test('geolocation denied gives a clear message and the app keeps working', async ({ page }) => {
  await base(page);
  await open(page);
  await setRoute(page);
  await waitForProfile(page);
  await showMode(page, 'route');
  await page.locator('.route-card').getByRole('button', { name: 'Start driving' }).click();
  const safety = page.getByRole('button', { name: 'I understand' });
  if (await safety.isVisible().catch(() => false)) await safety.click();
  await expect(page.locator('.toast-error', { hasText: /location/i })).toBeVisible({ timeout: 15_000 });
  await waitForProfile(page);
});

test('switching units and route while driving throws nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await base(page);
  await open(page);
  await setRoute(page);
  await waitForProfile(page);
  await startDriving(page, [A[0] + (B[0] - A[0]) * 0.3, A[1] + (B[1] - A[1]) * 0.3]);
  await expect(page.locator('.drive-bar')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__store!.set({ units: 'metric' }));
  await setRoute(page, [B[0] + 0.5, B[1]]);
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__store!.set({ units: 'imperial' }));
  expect(errors).toEqual([]);
});
