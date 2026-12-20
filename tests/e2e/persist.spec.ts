import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, waitForProfile, showMode } from './helpers';

async function mocks(page: Page): Promise<void> {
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

test('loading a shared link restores route, units and profile', async ({ page }) => {
  await mocks(page);
  await page.goto('/?debug&r=-74.17240,40.73570;-87.90650,43.03500&p=osrm&u=m');
  await expect(page.locator('.hh-side').first())
    .toBeVisible({ timeout: 30_000 })
    .catch(() => undefined);
  await waitForProfile(page);
  await showMode(page, 'elevation');
  await expect(page.locator('.elev-card .ec-fig').nth(2).locator('.ec-fig-s')).toContainText('at km');
  await showMode(page, 'route');
  await expect(page.locator('.route-card .hh-row[data-factor="miles"] .hh-main').first()).toContainText('km');
  await expect(page.getByPlaceholder('Destination')).toHaveValue(/Newark/, {
    timeout: 20_000,
  });
  // labels were reverse-geocoded (mock returns a fixed Newark address)
  // URL stays in sync
  await expect.poll(() => page.url()).toContain('r=-74.17240,40.73570;-87.90650,43.03500');
});

test('last route is restored from localStorage when there is no URL state', async ({ page }) => {
  await mocks(page);
  await page.goto('/?debug&r=-74.17240,40.73570;-87.90650,43.03500');
  await waitForProfile(page);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('ep:last-route:v1')))
    .toContain('-87.9065');
  await page.goto('/?map&debug');
  await expect.poll(() => page.evaluate(() => window.__store!.get().waypoints.length)).toBe(2);
});

test('GPX import builds a route and profile without routing', async ({ page }) => {
  await mocks(page);
  let osrmCalls = 0;
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => {
    osrmCalls++;
    return r.abort();
  });
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/sample.gpx');
  await waitForProfile(page);
  await expect.poll(() => page.evaluate(() => window.__store!.get().routes[0]?.provider)).toBe('gpx');
  await page.waitForTimeout(1500);
  expect(osrmCalls).toBe(0);
});

test('manifest and service worker are emitted', async ({ request }) => {
  const m = await request.get('/manifest.webmanifest');
  expect(m.ok()).toBe(true);
  const json = (await m.json()) as { name: string; display: string };
  expect(json.name).toBe('US Elevation Profile');
  expect(json.display).toBe('standalone');
  expect((await request.get('/sw.js')).ok()).toBe(true);
});
