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
 * Press on the map for `holdMs`, with explicit event timestamps so the gesture length is what the test says.
 * CDP answers a press only once the page has acknowledged it, so on a busy machine a release sent after awaiting
 * the press can come seconds later; a tap (< 300 ms) therefore queues both events at once.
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
  const t1 = t0 + holdMs / 1000;
  const down = opts.touch
    ? () =>
        cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: t0 })
    : async () => {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, timestamp: t0 });
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x,
          y,
          button: 'left',
          buttons: 1,
          clickCount: 1,
          timestamp: t0,
        });
      };
  const up = () =>
    opts.touch
      ? cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: t1 })
      : cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x,
          y,
          button: 'left',
          buttons: 0,
          clickCount: 1,
          timestamp: t1,
        });
  if (holdMs < 300) {
    // a tap: queue press and release together, as real input arrives. Waiting for the press to be acknowledged
    // first can let the long-press timer of a busy page run before the release is even sent.
    if (!opts.touch) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, timestamp: t0 });
    await Promise.all([
      opts.touch
        ? down()
        : cdp.send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x,
            y,
            button: 'left',
            buttons: 1,
            clickCount: 1,
            timestamp: t0,
          }),
      up(),
    ]);
  } else {
    await down();
    await page.waitForTimeout(holdMs);
    await up();
  }
  await cdp.detach();
}

export async function longPressMap(page: Page, fx = 0.5, fy = 0.5): Promise<void> {
  await pressMap(page, 900, { fx, fy });
}

/** The elevation profile has been computed and the chart is drawn (on a phone the chart shows only in Elevation mode). */
export async function waitForProfile(page: Page, timeout = 30_000): Promise<void> {
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready', null, { timeout });
  await page.locator('.pp-chart canvas').first().waitFor({ state: 'attached', timeout });
}

/** Switch the Map page's panel: Route · Elevation · Tolls · Live (the chips under the stops card, or the rail's segmented control). */
export async function showMode(page: Page, mode: 'route' | 'elevation' | 'tolls' | 'live'): Promise<void> {
  // a phone has no Elevation mode on the Map: the chart is its own page; the other modes live on the Map page
  const phone = await page.evaluate(() => 'compact' in document.documentElement.dataset);
  if (phone) {
    const want = mode === 'elevation' ? 'Elevation' : 'Map';
    const link = page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: want, exact: true });
    if ((await link.getAttribute('aria-current')) !== 'page') await link.click();
    if (mode === 'elevation') return;
  }
  const b = page.locator(`.map-menu [data-mode="${mode}"]`);
  if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
}

/** On the Fuel page: pick a view of its segmented control (Now · Fill-ups · Days). */
export async function fuelView(page: Page, name: 'Now' | 'Fill-ups' | 'Days'): Promise<void> {
  await page.locator('.fuel-page').waitFor({ state: 'visible' });
  await page.locator('.fuel-page .ns-seg').getByRole('tab', { name, exact: true }).click();
}

/** Opens the Settings page, on a phone or the rail. */
export async function openSettings(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ep:go', { detail: 'settings' })));
  await page.locator('.ns-page[data-page="settings"]').waitFor({ state: 'visible' });
}

/** On Settings: opens a truck number sheet (`Gross vehicle weight`, …) and returns its dialog. */
export async function openTruckSheet(page: Page, title: string): Promise<import('@playwright/test').Locator> {
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: new RegExp(`^${title}`) }).click();
  const sheet = page.getByRole('dialog', { name: title });
  await sheet.waitFor({ state: 'visible' });
  return sheet;
}
