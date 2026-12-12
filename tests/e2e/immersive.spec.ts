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
  for (const name of ['Zoom in', 'Zoom out', 'Terrain options', 'Exit immersive view', 'Show my location', 'Tilt slider']) {
    await expect(page.getByRole('button', { name }), name).toBeVisible();
  }
  await expect(page.locator('.maplibregl-ctrl-compass')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drone camera' })).toBeVisible();
  // touch screens get 44 px targets, like the other map buttons
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  if (coarse) for (const b of await page.locator('.imm-ctrl button:visible').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // the map fills the screen and is tilted into 3D
  const box = (await page.locator('#map').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(840);
  await expect.poll(() => pitch(page)).toBeCloseTo(45, 0);
  // the tilt slider along the top, clear of the map buttons: 0° to 90°, and the camera stays in the air at the top end
  const tilt = page.locator('#imm-tilt');
  await expect(tilt).toBeVisible();
  const bar = (await page.locator('.imm-tiltbar').boundingBox())!;
  expect(bar.y).toBeLessThan(80);
  const zoomIn = (await page.getByRole('button', { name: 'Zoom in' }).boundingBox())!;
  expect(bar.x + bar.width).toBeLessThanOrEqual(zoomIn.x);
  await expect(page.locator('.imm-bar')).toBeHidden(); // the drone panel only when opened
  await expect(tilt).toHaveAttribute('min', '0');
  await expect(tilt).toHaveAttribute('max', '90');
  await expect(page.locator('output[for="imm-tilt"]')).toHaveText('45°');
  await tilt.fill('90');
  await expect.poll(() => pitch(page)).toBeGreaterThan(89);
  await expect(page.locator('output[for="imm-tilt"]')).toHaveText('90°');
  await tilt.fill('0');
  await expect.poll(() => pitch(page)).toBeLessThan(1);
  await tilt.fill('45');
  // the Tilt button hides the slider, and the choice is kept
  const tiltBtn = page.getByRole('button', { name: 'Tilt slider' });
  await expect(tiltBtn).toHaveAttribute('aria-pressed', 'true');
  await tiltBtn.click();
  await expect(tilt).toBeHidden();
  await expect(tiltBtn).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('ep:imm:tilt'))).toBe('0');
  await tiltBtn.click();
  await expect(tilt).toBeVisible();

  // the terrain options still open; the immersive view is on Satellite, and its look is its own
  const vis = (id: string) => page.evaluate((l) => window.__map!.getLayoutProperty(l, 'visibility') ?? 'visible', id);
  await expect.poll(() => vis('imagery-satellite')).toBe('visible');
  await page.getByRole('button', { name: 'Terrain options' }).click();
  await expect(page.getByLabel('Exaggeration')).toBeVisible();
  await expect(page.locator('#terrain-tilt')).toHaveValue('45'); // the options have the tilt slider too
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

test('phone: the drone circles, lands when tapped again or when the map is dragged; following modes need live', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole('button', { name: 'Immersive view', exact: true }).click();
  const droneBtn = page.getByRole('button', { name: /Drone camera/ });
  await droneBtn.click();
  await expect(droneBtn).toHaveAttribute('aria-expanded', 'true');
  const modes = page.getByRole('group', { name: 'Drone camera' });
  await expect(modes.getByRole('button')).toHaveText(['Orbit', 'Helix', 'Behind', 'Side', 'Front']);
  for (const m of ['Behind', 'Side', 'Front']) await expect(modes.getByRole('button', { name: m })).toBeDisabled();
  await expect(page.getByText(/follow you during live navigation/)).toBeVisible();

  // Orbit: one circle per minute by default → about 6° a second
  await expect(page.locator('output[for="imm-speed"]')).toHaveText('60 s');
  const bearing = () => page.evaluate(() => window.__map!.getBearing());
  const b0 = await bearing();
  await modes.getByRole('button', { name: 'Orbit' }).click();
  await expect(modes.getByRole('button', { name: 'Orbit' })).toHaveAttribute('aria-pressed', 'true');
  await expect(droneBtn).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => Math.abs(((await bearing()) - b0 + 540) % 360 - 180), { timeout: 10_000 }).toBeGreaterThan(10);
  // tapping it again lands it
  await modes.getByRole('button', { name: 'Orbit' }).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().drone)).toBeNull();
  const landed = await bearing();
  await page.waitForTimeout(500);
  expect(await bearing()).toBeCloseTo(landed, 3);

  // Helix swings the tilt and height; dragging the map lands it
  await modes.getByRole('button', { name: 'Helix' }).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().drone)).toBe('helix');
  const box = (await page.locator('#map').boundingBox())!;
  await page.mouse.move(box.x + 120, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 340, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__store!.get().drone)).toBeNull();

  // with the simulator driving, Behind follows the direction of travel
  await page.evaluate(() => window.__live!.startSim());
  await expect(modes.getByRole('button', { name: 'Behind' })).toBeEnabled();
  await modes.getByRole('button', { name: 'Behind' }).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().drone)).toBe('behind');
  await expect.poll(async () => page.evaluate(() => {
    const s = window.__store!.get();
    const h = s.position?.heading;
    if (h == null) return 999;
    return Math.abs(((window.__map!.getBearing() - h + 540) % 360) - 180);
  }), { timeout: 15_000 }).toBeLessThan(25);
  // live ends → the following drone lands; leaving the view lands any drone
  await page.evaluate(() => window.__live!.stop());
  await expect.poll(() => page.evaluate(() => window.__store!.get().drone)).toBeNull();
  await modes.getByRole('button', { name: 'Orbit' }).click();
  await page.getByRole('button', { name: 'Exit immersive view' }).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().drone)).toBeNull();
});
