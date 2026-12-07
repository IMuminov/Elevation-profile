import { expect, test } from '@playwright/test';

const cases: Array<[string, [number, number], number, number]> = [
  ['Denver', [-104.9903, 39.7392], 1609, 30],
  ['Mt. Whitney', [-118.2923, 36.5785], 4421, 60],
  ['Badwater', [-116.825, 36.2299], -86, 20],
  ['Newark', [-74.1724, 40.7357], 22, 18],
];

test('@network sampler matches known elevations', async ({ page }) => {
  test.skip(!process.env.E2E_NETWORK, 'set E2E_NETWORK=1');
  test.setTimeout(90_000);
  await page.goto('/?debug=1');
  await page.waitForFunction(() => typeof window.__sample === 'function');
  for (const [name, ll, expected, tol] of cases) {
    const v = await page.evaluate((p) => window.__sample?.(p as [number, number], 12), ll);
    console.warn(`${name}: ${v} (expected ~${expected})`);
    expect(Math.abs((v ?? NaN) - expected), name).toBeLessThanOrEqual(tol);
  }
});

test('tap does nothing; tap-and-hold opens inspect popup (mocked tiles)', async ({ page }) => {
  await page.route('**/tiles.openfreemap.org/styles/**', (r) =>
    r.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#ddd' } }],
      },
    }),
  );
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) =>
    r.fulfill({
      path: 'tests/fixtures/tiles/terrarium-flat-300m.png',
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.goto('/?debug');
  await page.waitForFunction(() => window.__map?.isStyleLoaded());
  const box = await page.locator('#map').boundingBox();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  // A plain tap must not open anything.
  await page.mouse.click(cx, cy);
  await page.waitForTimeout(900);
  await expect(page.locator('.inspect-popup')).toHaveCount(0);
  // Press and hold opens the popup, and it stays open after release.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(page.locator('.inspect-popup')).toBeVisible();
  await expect(page.locator('.inspect-elev')).toContainText('984 ft / 300 m', { timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Route from here' })).toBeVisible();
});
