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
  // the Satellite look (src/map/basemapMode.ts): any image will do
  await page.route('**/basemap.nationalmap.gov/**', (r) =>
    r.fulfill({ path: 'tests/fixtures/tiles/terrarium-flat-300m.png', contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }),
  );
  // the dollar → so'm rate (src/money/fx.ts): the bank answers, the fallback is never needed
  await page.route('**/cbu.uz/**', (r) =>
    r.fulfill({ json: [{ Ccy: 'USD', Nominal: '1', Rate: '12172.12', Date: '09.12.2026' }], headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.route('**/open.er-api.com/**', (r) => r.abort());
  // the weather where the truck is now (Today's tile): a made-up answer in Open-Meteo's shape
  // and the hourly forecast along the route (Today → Weather): every place cloudy at 2 °C, snowing from 18:00 to 20:00
  // UTC on 2026-12-09 (the tests' "now" is 15:00 UTC), the road frozen from 21:00 to 23:00; one object per place asked
  await page.route('**/api.open-meteo.com/v1/forecast**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (q.has('hourly')) {
      const n = Number(q.get('forecast_hours') ?? 48) + 1, t0 = Date.UTC(2026, 11, 9, 14) / 1000;
      const col = <T>(f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
      const snow = (i: number): boolean => i >= 4 && i <= 6;
      const one = { timezone: 'America/New_York', hourly: { time: col((i) => t0 + i * 3600), temperature_2m: col((i) => (snow(i) ? -1 : 2)), precipitation_probability: col((i) => (snow(i) ? 80 : 10)),
        precipitation: col((i) => (snow(i) ? 1.5 : 0)), weather_code: col((i) => (snow(i) ? 73 : 3)), wind_speed_10m: col(() => 5), wind_direction_10m: col(() => 270), wind_gusts_10m: col(() => 9), visibility: col(() => 20000), is_day: col(() => 1),
        // the road freezes for three hours after the snow: black ice
        dew_point_2m: col(() => -6), soil_temperature_0cm: col((i) => (i >= 7 && i <= 9 ? -2 : 2)), cloud_cover: col((i) => (i >= 7 ? 10 : 90)) } };
      const places = (q.get('latitude') ?? '').split(',');
      return r.fulfill({ json: places.length > 1 ? places.map(() => one) : one, headers: { 'access-control-allow-origin': '*' } });
    }
    return r.fulfill({
      json: { latitude: 41.25, longitude: -95.75, current: { time: '2026-12-10T15:00', temperature_2m: 5, apparent_temperature: 1, relative_humidity_2m: 80, precipitation: 0, weather_code: 3, cloud_cover: 100, pressure_msl: 1013, wind_speed_10m: 6.26, wind_direction_10m: 315, wind_gusts_10m: 12, visibility: 20000, is_day: 1 } },
      headers: { 'access-control-allow-origin': '*' },
    });
  });
}

export async function mockGeocodeAndRoute(page: Page): Promise<void> {
  await page.route('**/photon.komoot.io/api/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    const city = /dallas|75201/i.test(q) ? { name:'Dallas', state:'Texas', coordinates:[-96.8,32.78] }
      : /atlanta|30303/i.test(q) ? { name:'Atlanta', state:'Georgia', coordinates:[-84.39,33.75] } : null;
    const body = city ? JSON.stringify({ features:[{ properties:{ name:city.name,state:city.state,countrycode:'US' },
      geometry:{type:'Point',coordinates:city.coordinates} }] })
      : /milw|oak creek|53154/i.test(q) ? fixture('photon-milwaukee.json') : fixture('photon-newark.json');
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

/** Shows a page (Today · Weeks · Log · Map · Settings), on a phone or the rail. */
export async function goTab(page: Page, tab: 'today' | 'weeks' | 'log' | 'map' | 'settings'): Promise<void> {
  await page.evaluate((t) => window.dispatchEvent(new CustomEvent('ep:go', { detail: t })), tab);
}

/** The Weeks page (it took over the old Trips and Money pages, docs/WEEKS_TRIPS_PLAN.md Part 12). */
export const weeksPage = (page: Page): import('@playwright/test').Locator => page.locator('.ns-page[data-page="weeks"]');

/** Weeks → Data → one source (Fill-ups, Recorded days, Costs, Statements, Mileage log). Returns the pushed screen. */
export async function openDataItem(page: Page, item: 'Fill-ups' | 'Recorded days' | 'Costs' | 'Statements' | 'Mileage log'): Promise<import('@playwright/test').Locator> {
  await goTab(page, 'weeks');
  const w = weeksPage(page);
  await w.waitFor({ state: 'visible' });
  const open = w.getByRole('group', { name: item, exact: true });
  if (await open.isVisible()) return open;
  // back to the page itself: every pushed screen closed with its back button
  for (let i = 0; i < 6 && await w.locator('.ns-layer:not([data-leaving])').count(); i++) {
    await w.locator('.ns-layer:not([data-leaving]):not([inert]) .ns-back').last().click();
    await page.waitForTimeout(300);
  }
  await w.locator('.ns-layer[data-leaving]').first().waitFor({ state: 'detached' }); // gone once it has slid out
  // Data is a pill on the Week view (and under the login when logged out)
  const week = w.getByRole('tab', { name: 'Week', exact: true });
  if (await week.isVisible() && (await week.getAttribute('aria-selected')) !== 'true') await week.click();
  await w.getByRole('button', { name: 'Data', exact: true }).first().click();
  await w.getByRole('group', { name: 'Data' }).getByRole('button', { name: new RegExp(`^${item}`) }).click();
  const screen = w.getByRole('group', { name: item, exact: true });
  await screen.waitFor({ state: 'visible' });
  return screen;
}

/**
 * Switch the Map page's view: Route · Elevation (the switch under the stops card). The same switch stays at the top
 * over a phone's chart, so the way out of Elevation is the way in.
 */
export async function showMode(page: Page, mode: 'route' | 'elevation'): Promise<void> {
  const link = page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map', exact: true });
  if ((await link.getAttribute('aria-current')) !== 'page') await goTab(page, 'map');
  const b = page.locator(`.map-menu [data-mode="${mode}"]`);
  if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
}

/**
 * Start driving with a made-up GPS position (there is no simulator: the browser's position is set instead). `at` is
 * [lng, lat]; move the truck later with `context.setGeolocation`. The safety notice is acknowledged first.
 */
export async function startDriving(page: Page, at: readonly [number, number]): Promise<void> {
  const ctx = page.context();
  await ctx.grantPermissions(['geolocation']);
  await ctx.setGeolocation({ longitude: at[0], latitude: at[1], accuracy: 10 });
  await page.evaluate(() => {
    localStorage.setItem('ep:safety-ack', '1');
    window.dispatchEvent(new Event('ep:start-nav'));
  });
  await page.waitForFunction(() => window.__store!.get().liveMode === 'gps' && window.__store!.get().progress !== null, null, { timeout: 20_000 });
}

/**
 * The old Trips page's views, now on Weeks → Data (docs/WEEKS_TRIPS_PLAN.md Part 12): Days and Recorded are the
 * Recorded days screen, Fill-ups its own.
 */
export async function tripsView(page: Page, name: 'Days' | 'Fill-ups' | 'Recorded'): Promise<import('@playwright/test').Locator> {
  return openDataItem(page, name === 'Fill-ups' ? 'Fill-ups' : 'Recorded days');
}

/** Today → Fuel now: the current route's fuel cards (they were Fuel · Now). Returns the pushed screen. */
export async function openFuelNow(page: Page): Promise<import('@playwright/test').Locator> {
  await goTab(page, 'today');
  const today = page.locator('.ns-page[data-page="today"]');
  if (!(await today.locator('.fp-nowscreen').first().isVisible().catch(() => false))) await today.getByRole('button', { name: /^Fuel now/ }).click();
  const screen = today.locator('.fp-nowscreen').first();
  await screen.waitFor({ state: 'visible' });
  return screen;
}

/** Opens the Settings page, on a phone or the rail. */
export async function openSettings(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ep:go', { detail: 'settings' })));
  await page.locator('.ns-page[data-page="settings"]').waitFor({ state: 'visible' });
}

/** On Settings: opens Advanced (weight, typical MPG, the truck model, the resets). */
export async function openAdvanced(page: Page): Promise<import('@playwright/test').Locator> {
  const pg = page.locator('.ns-page[data-page="settings"]');
  await pg.getByRole('button', { name: /^Advanced/ }).click();
  const layer = pg.locator('.ns-layer').last();
  await layer.getByRole('heading', { name: 'No longer needed' }).waitFor({ state: 'visible' });
  return layer;
}

/** On Settings: opens a truck number sheet (`Gross vehicle weight`, …) and returns its dialog. */
export async function openTruckSheet(page: Page, title: string): Promise<import('@playwright/test').Locator> {
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: new RegExp(`^${title}`) }).click();
  const sheet = page.getByRole('dialog', { name: title });
  await sheet.waitFor({ state: 'visible' });
  return sheet;
}

/**
 * The Trip screen, design C (2026-12-20): opens one of the screens behind it — `money` (What did it cost me? → Money
 * and fuel), `time` (Stops and phases), `went` (How did it go?), `load` (The load) — and returns it.
 */
export async function openTripSub(trip: import('@playwright/test').Locator, kind: 'money' | 'time' | 'went' | 'load'): Promise<import('@playwright/test').Locator> {
  const id = await trip.getAttribute('data-trip');
  const opener = kind === 'money' ? trip.locator('[data-ans="cost"]') : kind === 'went' ? trip.locator('[data-ans="went"]')
    : trip.getByRole('button', { name: kind === 'time' ? /^Stops and phases/ : /^The load/ });
  await opener.click();
  const sub = trip.page().locator(`.wk-trip-sub[data-trip="${id}"][data-sub="${kind}"]`);
  await sub.waitFor({ state: 'visible' });
  return sub;
}
/** Back from a screen behind the Trip screen to the Trip screen. */
export const backToTrip = (page: Page): Promise<void> => weeksPage(page).getByRole('button', { name: 'Trip', exact: true }).last().click();

/** A made-up Android app: answers the bridge with nothing much, so app-only screens show. */
export async function fakeAndroidApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const answers: Record<string, unknown> = { 'app.info': { versionCode: 105, versionName: '0.5.5', bridge: 1, methods: ['app.info', 'app.ready'] } };
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage(text: string) {
        const m = JSON.parse(text) as { id: number; method: string };
        setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, ok: true, result: answers[m.method] ?? {} }) }), 0);
      },
    };
    (window as unknown as { ElevationNative: typeof port }).ElevationNative = port;
  });
}

/** Waits for the moves under way to end (a page dissolving in is see-through for a moment); endless ones do not count. */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
}
