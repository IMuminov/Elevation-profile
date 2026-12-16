import { mockMapNetwork } from './helpers';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const flatTile = readFileSync('tests/fixtures/tiles/terrarium-flat-300m.png');
const style = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe6e9' } }],
};

test('map and 3D toggle work with mocked network', async ({ page }) => {
  await mockMapNetwork(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.route('**/tiles.openfreemap.org/styles/**', (r) => r.fulfill({ json: style }));
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) =>
    r.fulfill({ body: flatTile, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.goto('/?map&debug');
  await expect(page.locator('#map canvas.maplibregl-canvas')).toBeVisible();
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  if (await page.evaluate(() => 'compact' in document.documentElement.dataset)) await page.evaluate(() => window.__store!.set({ mapMode: 'route' }));
  // no legend any more; 3D starts off, and its terrain source is added only when it is switched on
  await expect(page.locator('.legend')).toHaveCount(0);
  const btn = page.getByRole('button', { name: '3D', exact: true });
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__map!.getSource('dem-terrain') == null)).toBe(true);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => window.__map!.getTerrain()?.exaggeration)).toBe(1.5);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false', { timeout: 5000 });
  await expect.poll(() => page.evaluate(() => window.__map!.getTerrain())).toBeNull();
  expect(errors).toEqual([]);
});

test('@network real terrain screenshot (Colorado)', async ({ page }) => {
  test.skip(!process.env.E2E_NETWORK, 'set E2E_NETWORK=1');
  test.setTimeout(120_000);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.evaluate(() => window.__map?.jumpTo({ center: [-105.6, 39.6], zoom: 8, pitch: 60 }));
  await page.waitForTimeout(8000);
  await page.screenshot({ path: 'test-results/terrain-colorado.png' });
});
