import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

export const fixture = (name: string): string => readFileSync(`tests/fixtures/${name}`, 'utf8');

export async function mockMapNetwork(page: Page): Promise<void> {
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
}

export async function mockGeocodeAndRoute(page: Page): Promise<void> {
  await page.route('**/photon.komoot.io/api/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    const body = /milw/i.test(q) ? fixture('photon-milwaukee.json') : fixture('photon-newark.json');
    return r.fulfill({
      body,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  await page.route('**/photon.komoot.io/reverse**', (r) =>
    r.fulfill({
      body: fixture('photon-reverse.json'),
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.route('**/valhalla1.openstreetmap.de/**', (r) =>
    r.fulfill({
      body: fixture('valhalla-trip.json'),
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
}

/** Press and hold on the map (long press opens the inspect popup; a plain tap does nothing). */
/**
 * Press on the map for exactly `holdMs`, by event timestamps. With CDP, the release is only sent once the page
 * has acknowledged the press, so on a busy machine a quick tap sent as two plain events can really last over a
 * second. Explicit timestamps make the gesture length what the test says it is.
 */
export async function pressMap(
  page: Page,
  holdMs: number,
  opts: { fx?: number; fy?: number; x?: number; y?: number; touch?: boolean } = {},
): Promise<void> {
  const box = (await page.locator('#map').boundingBox())!;
  const x = opts.x ?? box.x + box.width * (opts.fx ?? 0.5);
  const y = opts.y ?? box.y + box.height * (opts.fy ?? 0.5);
  const cdp = await page.context().newCDPSession(page);
  const t0 = Date.now() / 1000;
  if (opts.touch) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: t0 });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: t0 + holdMs / 1000 });
  } else {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, timestamp: t0 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1, timestamp: t0 });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
      timestamp: t0 + holdMs / 1000,
    });
  }
  await cdp.detach();
}

export async function longPressMap(page: Page, fx = 0.5, fy = 0.5): Promise<void> {
  await pressMap(page, 900, { fx, fy });
}

/** The elevation profile has been computed and the chart is drawn. */
export async function waitForProfile(page: Page, timeout = 30_000): Promise<void> {
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready', null, { timeout });
  await page.locator('.pp-chart canvas').first().waitFor({ state: 'visible', timeout });
}

/** Secondary trip statistics live behind the strip's "Trip details" disclosure. */
export async function openTripDetails(page: Page): Promise<void> {
  const b = page.getByRole('button', { name: 'Trip details' });
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
}
