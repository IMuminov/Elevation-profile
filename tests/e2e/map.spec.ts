import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const flatTile = readFileSync('tests/fixtures/tiles/terrarium-flat-300m.png');
const style = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe6e9' } }],
};

test('map, legend and 3D toggle work with mocked network', async ({ page }) => {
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
  // phones never show the elevation legend (graph focus); other layouts do
  const phone = await page.evaluate(() => 'compact' in document.documentElement.dataset);
  if (!phone) await expect(page.locator('.legend')).toBeVisible();
  else await expect(page.locator('.legend')).toBeHidden();
  const btn = page.getByRole('button', { name: '3D', exact: true });
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false', { timeout: 5000 });
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__store?.set({ units: 'metric' }));
  await expect(page.locator('.legend-labels')).toContainText('4,000');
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
