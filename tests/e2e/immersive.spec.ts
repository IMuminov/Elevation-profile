import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';

async function open(page: Page): Promise<void> {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/?map&debug&r=${ROUTE}`);
  await expect(page.locator('.rp-route')).toHaveCount(2, { timeout: 15_000 });
  await expect(page.locator('html')).toHaveAttribute('data-map-ready', '1', { timeout: 15_000 });
}

const pitch = (page: Page) => page.evaluate(() => window.__map!.getPitch());

test('phone: immersive view leaves only the map and its camera controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole('button', { name: 'Immersive view', exact: true }).click();

  // gone: page bar, planner, view chips, sheet, stats strip, 3D / night / full screen buttons
  for (const sel of ['.nav-shell', '.side-panel', '.map-menu', '.profile-panel', '.stats-strip', '.terrain-3d', '.theme-toggle', '.maplibregl-ctrl-fullscreen']) {
    await expect(page.locator(sel).first(), sel).toBeHidden();
  }
  // kept: zoom, compass, terrain options, and Exit / My location / Tilt
  for (const name of ['Zoom in', 'Zoom out', 'Terrain options', 'Exit immersive view', 'Show my location']) {
    await expect(page.getByRole('button', { name }), name).toBeVisible();
  }
  await expect(page.locator('.maplibregl-ctrl-compass')).toBeVisible();
  const tilt = page.getByRole('button', { name: /Tilt the view/ });
  await expect(tilt).toBeVisible();
  // touch screens get 44 px targets, like the other map buttons
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  if (coarse) for (const b of await page.locator('.imm-ctrl button:visible').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // the map fills the screen and is tilted into 3D
  const box = (await page.locator('#map').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(840);
  await expect.poll(() => pitch(page)).toBeCloseTo(45, 0);
  // tilt steps 45° → 70° → flat
  await tilt.click();
  await expect.poll(() => pitch(page)).toBeGreaterThan(68);
  await tilt.click();
  await expect.poll(() => pitch(page)).toBeLessThan(1);
  await expect(tilt).toHaveAttribute('aria-label', 'Tilt the view (now flat)');

  // the terrain options still open; the immersive view is on Satellite, and its look is its own
  const vis = (id: string) => page.evaluate((l) => window.__map!.getLayoutProperty(l, 'visibility') ?? 'visible', id);
  await expect.poll(() => vis('imagery-satellite')).toBe('visible');
  await page.getByRole('button', { name: 'Terrain options' }).click();
  await expect(page.getByLabel('Exaggeration')).toBeVisible();
  const style = page.getByRole('group', { name: 'Map style' });
  await expect(style.getByRole('button', { name: 'Satellite' })).toHaveAttribute('aria-pressed', 'true');
  await style.getByRole('button', { name: 'Topo' }).click();
  await expect.poll(() => vis('imagery-topo')).toBe('visible');
  await expect.poll(() => vis('imagery-satellite')).toBe('none');
  await style.getByRole('button', { name: 'Satellite' }).click();
  await page.getByRole('button', { name: 'Terrain options' }).click();

  await page.getByRole('button', { name: 'Exit immersive view' }).click();
  await expect(page.locator('.map-menu')).toBeVisible();
  await expect(page.locator('.nav-shell')).toBeVisible();
  // the normal map is back on its own look
  await expect.poll(() => vis('imagery-satellite')).toBe('none');
  await expect.poll(() => vis('elevation-tint')).toBe('visible');
  await expect(page.locator('.terrain-3d')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show my location' })).toBeHidden();
});

test('phone: My location flies to the GPS fix; Escape and leaving the page end the view', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 39.7392, longitude: -104.9903 });
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole('button', { name: 'Immersive view', exact: true }).click();
  await page.getByRole('button', { name: 'Show my location' }).click();
  await expect(page.locator('.imm-me')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => {
    const c = window.__map!.getCenter();
    return Math.abs(c.lng + 104.9903) < 0.01 && Math.abs(c.lat - 39.7392) < 0.01 && window.__map!.getZoom() >= 14;
  }), { timeout: 10_000 }).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('.map-menu')).toBeVisible();
  await expect(page.locator('.imm-me')).toHaveCount(0);

  await page.getByRole('button', { name: 'Immersive view', exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ep:tab', { detail: 'today' })));
  await expect(page.locator('html')).not.toHaveAttribute('data-immersive', '');
});

test('iPad: the chart has the way in; the map takes the whole screen; exit brings the chart back', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await open(page);
  await page.locator('.pp-immersive').click();
  await expect(page.locator('.profile-panel')).toBeHidden();
  await expect(page.locator('.nav-shell')).toBeHidden();
  const box = (await page.locator('#map').boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBeGreaterThanOrEqual(1180);
  expect(await page.evaluate(() => window.__map!.getPadding())).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  await page.getByRole('button', { name: 'Exit immersive view' }).click();
  await expect(page.locator('.profile-panel')).toBeVisible();
  await expect(page.locator('.side-panel')).toBeVisible();
  // not kept across a reload
  await page.reload();
  await expect(page.locator('.side-panel')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('html')).not.toHaveAttribute('data-immersive', '');
});
