import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, settled } from './helpers';

// The Today page: the live load, the week so far, what needs attention. "Now" is Wed 2026-12-09 10:00 in New York.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'MADE-UP FREIGHT', weight: null, equipment: null, commodity: null, addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z' };
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '100 TEST RD JERSEY CITY, NJ 07097';
const OC = '500 E SAMPLE AVE OAK CREEK, WI 53154';
const DAL = '10 MAIN ST DALLAS, TX 75201';
const ATL = '500 PEACHTREE ST ATLANTA, GA 30303';
const LIVE = { ...base, id: 'T1', loadNo: 'T1', rate: 2400, pickup: stopOf('12-08-2026 08:00', JC, '07097'), delivery: stopOf('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
const NORATE = { ...base, id: 'T2', loadNo: 'T2', rate: null, pickup: stopOf('12-11-2026', DAL, '75201'), delivery: stopOf('12-12-2026', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };

/** `opts.auth: false` boots logged out; `opts.status` makes the bot answer that HTTP error. */
async function boot(page: Page, loads: unknown[], path = '/?debug', opts: { auth?: boolean; status?: number; fuel?: boolean } = {}): Promise<void> {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1')); // a live load starts live navigation, which would ask
  if (opts.auth !== false) await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  // the diesel price comes from a fill-up kept on this device (the estimate's dollars are priced from it)
  if (opts.fuel) await page.addInitScript(() => {
    const when = '2026-12-08T12:00:00.000Z';
    const fill = { id: 'F1', gallons: 120, pricePerGal: 4, totalUsd: 480, when, whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: when };
    localStorage.setItem('ep:fillups:v1', JSON.stringify({ v: 1, syncedAt: when, items: [fill] }));
  });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (opts.status) return r.fulfill({ status: opts.status, contentType: 'application/json', headers: cors, body: JSON.stringify({ message: 'The bot is down.' }) });
    // `fuel`: the bot's saved estimate for T1 (870 mi at 6.5 MPG, $4/gal): the live card's profit and MPG need it
    const fuel = opts.fuel ? { T1: { v: 1, loadId: 'T1', addressesHash: 'x', gallons: 870 / 6.5, loadedMiles: 870, deadheadMiles: 0, mpg: 6.5, pricePerGal: 4, costUsd: (870 / 6.5) * 4,
      cruiseMph: 62, weightLb: 40_000, modelVersion: 'test', approximate: false, calculatedAt: '2026-12-08T15:00:00Z' } } : undefined;
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads, fuel }) });
  });
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(path);
}

const today = (page: Page) => page.locator('.ns-page[data-page="today"]');

test('opens on Today: the live load, the week so far, and what needs attention', async ({ page }) => {
  await boot(page, [LIVE, NORATE]);
  await expect(today(page)).toBeVisible();
  const live = today(page).getByRole('region', { name: 'Live load' });
  await expect(today(page).locator('.td-top')).toContainText('Jersey City'); // the load's name is in the top row
  await expect(live).toContainText('Loaded ·'); // the trip's phase, not a meter: the tracker is not running
  // Part 12: the week so far is the work model's week: net, per hour over 168 h, trips, loaded miles, in one line
  const week = today(page).getByRole('group', { name: 'This week in figures' });
  await expect(week).toHaveText(/^Week\$[\d,]+ net · \$[\d.,]+\/h · \d+ trips? · [\d,]+ mi$/);
  const attention = today(page).locator('details.td-attention');
  await expect(attention).toHaveJSProperty('open', false); // collapsed until opened
  await expect(attention.getByRole('button', { name: /No rate yet/ })).toBeHidden();
  await attention.locator('summary').click();
  await expect(attention).toContainText('No rate yet');
  await page.screenshot({ path: 'tests/e2e/shots/today.png' });
  // a load row opens that load's Trip screen on Weeks
  await attention.getByRole('button', { name: /No rate yet/ }).click();
  await expect(page.locator('.ns-page[data-page="weeks"] .wk-trip[data-trip="T2"]')).toBeVisible();
});

// Part 11: a load delivered last week with no Delivered time; one tapped in the bot is not listed
test('a delivered load with no Delivered time needs attention', async ({ page }) => {
  const DONE = { ...base, id: 'T3', loadNo: 'T3', rate: 1500, pickup: stopOf('12-02-2026 08:00', DAL, '75201'), delivery: stopOf('12-03-2026 09:00', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };
  const TAPPED = { ...DONE, id: 'T4', loadNo: 'T4', pickup: stopOf('12-04-2026 08:00', ATL, '30303'), delivery: stopOf('12-05-2026 09:00', DAL, '75201'), pickedUpAt: '2026-12-04T13:30:00.000Z', deliveredAt: '2026-12-05T15:10:00.000Z' };
  await boot(page, [LIVE, DONE, TAPPED]);
  const attention = today(page).locator('details.td-attention');
  await attention.locator('summary').click();
  const row = attention.getByRole('button', { name: /no Delivered time given/ });
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  await expect(row).toContainText('Dallas');
  await row.click();
  await expect(page.locator('.ns-page[data-page="weeks"] .wk-trip[data-trip="T3"]')).toBeVisible();
});

// Part 12: between loads the card says since when, the miles and hours so far, with the next booked load under it
test('between loads: the card says since when, and the next booked load is under it', async ({ page }) => {
  const DONE = { ...base, id: 'T3', loadNo: 'T3', rate: 1500, pickup: stopOf('12-07-2026 08:00', DAL, '75201'), delivery: stopOf('12-08-2026 09:00', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 }, deliveredAt: '2026-12-08T16:40:00.000Z' };
  await boot(page, [DONE, NORATE]);
  const card = today(page).getByRole('region', { name: 'Between loads' });
  await expect(card).toContainText('Between loads since Tue 11:40 AM', { timeout: 15_000 });
  await expect(card).toContainText('Next: Dallas');
  await card.getByRole('button', { name: 'See the next load' }).click();
  await expect(page.locator('.ns-page[data-page="weeks"] .wk-trip[data-trip="T2"]')).toBeVisible();
});

test('logged out: Today asks for the login on Weeks instead of showing an empty day', async ({ page }) => {
  await boot(page, [LIVE], '/?debug', { auth: false });
  await expect(today(page)).toContainText('Log in on the Weeks page');
  await expect(today(page)).not.toContainText('Nothing needs attention.');
  await expect(today(page)).not.toContainText('No live or upcoming load.');
  // Fuel now is about the route on the map, not the bot: still one tap away
  await expect(today(page).getByRole('button', { name: /^Fuel now/ })).toBeVisible();
  await today(page).getByRole('button', { name: 'Log in on Weeks' }).click();
  await expect(page.locator('.ns-page[data-page="weeks"]')).toBeVisible();
});

test('a failed read shows an error with Try again, and a toast', async ({ page }) => {
  await boot(page, [LIVE], '/?debug', { status: 500 });
  await expect(page.locator('.toast-error', { hasText: 'Could not read your loads' })).toBeVisible({ timeout: 20_000 });
  await expect(today(page).getByRole('alert')).toContainText('The bot is down.');
  await expect(today(page).getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(today(page)).not.toContainText('Nothing needs attention.');
});

test('the load name on the live card is the button to its route on the Map', async ({ page }) => {
  await boot(page, [LIVE]);
  const live = today(page).getByRole('region', { name: 'Live load' });
  await expect(live).toBeVisible();
  await today(page).getByRole('button', { name: /: open the route$/ }).click(); // the load's name (owner, 2026-12-17)
  await expect(page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page', { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource)).toEqual({ kind: 'load', loadId: 'T1' });
});

test('the live card opens its load on Weeks', async ({ page }) => {
  await boot(page, [LIVE]);
  await today(page).getByRole('region', { name: 'Live load' }).getByRole('button', { name: 'Open load' }).click();
  await expect(page.locator('.ns-page[data-page="weeks"] .wk-trip[data-trip="T1"]')).toBeVisible();
});

test('the live card counts the money: net profit and estimated MPG; by the clock while tracking is off', async ({ page }) => {
  await boot(page, [LIVE], '/?debug', { fuel: true });
  const counters = today(page).getByRole('group', { name: 'This load so far' });
  await expect(counters).toContainText('Net profit');
  await expect(counters).toContainText('Est. MPG');
  await expect(counters).toContainText('Avg speed');
  // the arrival is the big number at the top (design "Calm with a terrain line", owner 2026-12-17)
  await expect(today(page).getByRole('region', { name: 'Live load' })).toContainText(/Arriving in \w/);
  await expect(today(page).locator('.td-ct-note')).toContainText('Live tracking is off');
  const earned = today(page).locator('.td-ct-v').first();
  const before = await earned.textContent();
  await page.screenshot({ path: 'tests/e2e/shots/today-counters-clock.png' });
  await page.clock.runFor(3_600_000); // whole dollars: a minute can round to the same figure
  await expect(earned).not.toHaveText(before ?? '');
});

test('one button by Settings shows the money in sum and back in dollars', async ({ page }) => {
  await boot(page, [LIVE], '/?debug', { fuel: true });
  // no large "Today" title, and the live load is a red dot (owner, 2026-12-17)
  await expect(today(page).locator('h1')).toHaveCount(0);
  await expect(today(page).getByRole('img', { name: 'Live' })).toBeVisible();
  const btn = today(page).locator('.td-top').getByRole('button', { name: /money in dollars\. Show Uzbek sum$/ });
  const earned = today(page).locator('.td-ct-v').first();
  await expect(btn).toHaveText('$UZS'); // "$ | UZS", the one in use on a white pill
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(earned).toContainText('$');
  await btn.focus();
  await page.clock.runFor(31_000); // the 30 s tick must not take the focus off the button
  await expect(btn).toBeFocused();
  await btn.click();
  const back = today(page).getByRole('button', { name: /money in Uzbek sum\. Show dollars$/ });
  await expect(back).toHaveAttribute('aria-pressed', 'true');
  await expect(earned).toHaveText(/^[\d,]+K$/); // thousands of sum, no letters (owner, 2026-12-17)
  await expect(today(page).locator('.td-ct-fx')).toContainText("1 $ = 12,172.12 UZS · Central Bank of Uzbekistan, 09.12.2026");
  await page.screenshot({ path: `tests/e2e/shots/today-counters-uzs-${test.info().project.name}.png` });
  await page.reload();
  await expect(today(page).locator('.td-ct-v').first()).toHaveText(/^[\d,]+K$/); // the choice and the rate are kept
  await today(page).getByRole('button', { name: /money in Uzbek sum\. Show dollars$/ }).click();
  await expect(today(page).locator('.td-ct-v').first()).toContainText('$');
  await expect(today(page).locator('.td-ct-fx')).toBeHidden();
});

test('the weather tile over the planned fuel opens the Weather screen with the wind compass', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 41.25, longitude: -95.75 }); // made-up place
  await boot(page, [LIVE], '/?debug', { fuel: true });
  const tile = today(page).getByRole('button', { name: /5° Cloudy Wind NW 14 mph, gusts 27/ });
  await expect(tile).toBeVisible();
  // under the live card: the weather, then the planned fuel
  const fuel = today(page).getByRole('button', { name: /Planned fuel/ });
  await expect(fuel.locator('.td-wx-temp')).toHaveText('$535');
  await expect(fuel).toContainText('133.8 gal · 6.5 mpg');
  await expect(fuel).toContainText('$0.62 a mile');
  await expect(fuel).toContainText(/gal burned/); // the amber bar burns down by the clock while tracking is off
  const live = (await today(page).getByRole('region', { name: 'Live load' }).boundingBox())!;
  const w = (await tile.boundingBox())!, f = (await fuel.boundingBox())!;
  expect(w.y).toBeGreaterThan(live.y + live.height - 1);
  // side by side, a phone included (design "Calm with a terrain line", owner 2026-12-17)
  expect(Math.abs(f.y - w.y)).toBeLessThan(2); expect(f.x).toBeGreaterThan(w.x + w.width - 1);
  expect(Math.abs(f.width - w.width)).toBeLessThan(2);
  expect(Math.abs(f.height - w.height)).toBeLessThan(2); // the same size as the weather (owner, 2026-12-17)
  await page.screenshot({ path: `tests/e2e/shots/today-weather-tile-${test.info().project.name}.png` });
  await tile.click();
  const screen = page.locator('.wx2');
  await expect(page.locator('.wx2-here')).toHaveText('5° here');
  // the details here and the compass are folded under the big card and the road line
  await screen.getByText('More about the weather here').click();
  await expect(screen.locator('.wx-rows')).toContainText('14 mph from the NW (315°)');
  await screen.getByText('Wind compass (turns with your phone)').click();
  await expect(screen.getByRole('region', { name: 'Wind compass' })).toBeVisible();
  await page.clock.runFor(3_500); // no compass in the test browser: north up, the wind by its bearing
  await expect(screen.locator('.wc-heading')).toHaveText('North is up');
  await expect(screen.locator('.wc-side')).toHaveText('Wind from the NW');
  await page.screenshot({ path: `tests/e2e/shots/today-weather-screen-${test.info().project.name}.png` });
});

test('the Weather screen shows the forecast along the load\'s route at the time the truck gets to each place', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 41.25, longitude: -95.75 }); // made-up place
  await boot(page, [LIVE], '/?debug', { fuel: true });
  // the live load's route is put on the map by itself
  await expect.poll(() => page.evaluate(() => window.__store!.get().routes.length), { timeout: 20_000 }).toBeGreaterThan(0);
  await today(page).getByRole('button', { name: /Wind NW 14 mph/ }).click();
  // the big card goes to what matters most: the made-up forecast snows from 18:00 UTC and the road freezes after it, so
  // black ice takes the top; the snow is one of the small tiles under it
  const hero = page.locator('.wxh');
  await expect(hero).toHaveAttribute('data-kind', 'ice');
  await expect(hero.locator('.wxh-title')).toContainText('Black ice');
  await expect(hero.locator('.wxh-cap')).toContainText(/in \d+ h/);
  await expect(hero.locator('.wxh-sub')).toContainText(/E[SD]T\. Road wet from snow in the last 3 h, road surface at −2°, clear sky/);
  await expect(hero.locator('.wxa-ice')).toBeVisible();
  await expect(page.locator('.wxh-tile[data-level="2"]').filter({ hasText: 'Snow' })).toContainText(/From \d\d:\d\d/);
  // the road line: the start (the truck is not on the route yet), where the snow starts, the ice, the end
  await expect(page.locator('.wxr li')).toHaveCount(5);
  await expect(page.locator('.wxr li').first()).toContainText(/^\d\d:\d\d Jersey City, NJ/);
  await expect(page.locator('.wxr li[data-h="snow"]').first()).toBeVisible();
  await expect(page.locator('.wxr li[data-h="ice"] .wxr-chip').first()).toHaveText('Black ice');
  await page.screenshot({ path: `tests/e2e/shots/today-weather-hazards-${test.info().project.name}.png`, fullPage: true });
  // the hour-by-hour list, one tap away
  await page.locator('.wxr-all').click();
  const along = page.getByRole('region', { name: 'Weather along the route' });
  await expect(along.locator('.rw-row').first()).toBeVisible();
  const rows = along.locator('.rw-row');
  expect(await rows.count()).toBeGreaterThan(2);
  // the end of the route is the delivery, named as the load names it, with its arrival time in the place's own zone
  await expect(rows.last()).toContainText('Oak Creek');
  await expect(rows.last().locator('.rw-time')).toHaveText(/\d\d:\d\d E[SD]T$/);
  await expect(along.locator('.rw-row[data-hazard="snow"]').first()).toBeVisible();
  // plain driving time, with no choice to add anything to it
  await expect(along.getByRole('checkbox')).toHaveCount(0);
  await along.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `tests/e2e/shots/today-weather-route-${test.info().project.name}.png` });
});

// Made-up forecasts for every place on the route, hour by hour (i = hours from 14:00 UTC): one scene per kind of big card.
const SCENES: Record<'clear' | 'cold' | 'snow' | 'wind', (i: number) => Record<string, number>> = {
  clear: () => ({ temperature_2m: 20, precipitation_probability: 0, precipitation: 0, weather_code: 1, wind_speed_10m: 3, wind_direction_10m: 200, wind_gusts_10m: 5, visibility: 20000, is_day: 1, dew_point_2m: 5, soil_temperature_0cm: 20, cloud_cover: 10 }),
  cold: (i) => ({ temperature_2m: -16 - (i % 7), precipitation_probability: 0, precipitation: 0, weather_code: 0, wind_speed_10m: 4, wind_direction_10m: 320, wind_gusts_10m: 7, visibility: 20000, is_day: 1, dew_point_2m: -35, soil_temperature_0cm: -18, cloud_cover: 0 }),
  snow: (i) => ({ temperature_2m: -3, precipitation_probability: 90, precipitation: i >= 3 && i <= 6 ? 2.5 : 0.8, weather_code: i >= 3 && i <= 6 ? 75 : 71, wind_speed_10m: 5, wind_direction_10m: 300, wind_gusts_10m: 9, visibility: 900, is_day: 1, dew_point_2m: -4, soil_temperature_0cm: -2, cloud_cover: 100 }),
  wind: (i) => ({ temperature_2m: 8, precipitation_probability: 0, precipitation: 0, weather_code: 2, wind_speed_10m: i >= 3 && i <= 6 ? 15 : 6, wind_direction_10m: 0, wind_gusts_10m: i >= 3 && i <= 6 ? 25 : 10, visibility: 20000, is_day: 1, dew_point_2m: -2, soil_temperature_0cm: 8, cloud_cover: 40 }),
};

for (const kind of Object.keys(SCENES) as Array<keyof typeof SCENES>) {
  test(`the Weather screen's big card adapts to the drive: ${kind}`, async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 41.25, longitude: -95.75 }); // made-up place
    await boot(page, [LIVE], '/?debug', { fuel: true });
    await page.route('**/api.open-meteo.com/v1/forecast**', (r) => {
      const q = new URL(r.request().url()).searchParams;
      if (!q.has('hourly')) return r.fallback();
      const n = Number(q.get('forecast_hours') ?? 48) + 1, t0 = Date.UTC(2026, 11, 9, 14) / 1000;
      const hours = Array.from({ length: n }, (_, i) => SCENES[kind](i));
      const hourly: Record<string, number[]> = { time: hours.map((_, i) => t0 + i * 3600) };
      for (const k of Object.keys(hours[0]!)) hourly[k] = hours.map((x) => x[k]!);
      const one = { timezone: 'America/New_York', hourly };
      const places = (q.get('latitude') ?? '').split(',');
      return r.fulfill({ json: places.length > 1 ? places.map(() => one) : one, headers: { 'access-control-allow-origin': '*' } });
    });
    await expect.poll(() => page.evaluate(() => window.__store!.get().routes.length), { timeout: 20_000 }).toBeGreaterThan(0);
    await today(page).getByRole('button', { name: /Wind NW 14 mph/ }).click();
    const hero = page.locator('.wxh');
    await expect(hero).toHaveAttribute('data-kind', kind);
    if (kind === 'clear') {
      await expect(hero.locator('.wxh-title')).toContainText('Clear all');
      await expect(hero.locator('.wxa-sun')).toBeVisible();
      await expect(page.locator('.wxh-tile[data-level="0"]')).toHaveCount(3);
    } else if (kind === 'cold') {
      await expect(hero.locator('.wxh-big')).toHaveText('−22°');
      await expect(hero.locator('.wxh-tip')).toContainText('anti-gel');
    } else if (kind === 'snow') {
      await expect(hero.locator('.wxh-title')).toContainText('Heavy snow');
      await expect(hero.locator('.wxa-flake').first()).toBeAttached();
      await expect(page.locator('.wxh-tile').filter({ hasText: 'Black ice' })).toContainText('Watch');
    } else {
      await expect(hero.locator('.wxh-big')).toHaveText('56 mph');
      await expect(hero.locator('.wxh-side')).toContainText('Wind from your');
    }
    // the screen has finished sliding in: the card stays put
    let last = NaN;
    await expect.poll(async () => { const x = await hero.evaluate((e) => e.getBoundingClientRect().left); const still = x === last; last = x; return still; }, { intervals: [200] }).toBe(true);
    await page.screenshot({ path: `tests/e2e/shots/today-weather-${kind}-${test.info().project.name}.png` });
  });
}

test('the Weather screen at night uses the night colours', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' }); // night follows the device by default
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 41.25, longitude: -95.75 }); // made-up place
  await boot(page, [LIVE], '/?debug', { fuel: true });
  await expect.poll(() => page.evaluate(() => window.__store!.get().routes.length), { timeout: 20_000 }).toBeGreaterThan(0);
  await today(page).getByRole('button', { name: /Wind NW 14 mph/ }).click();
  await expect(page.locator('.wxh')).toHaveAttribute('data-kind', 'ice');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.locator('.wxh').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(65, 48, 45)');
  expect(await page.locator('.wxr-card').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(29, 27, 25)');
  await page.screenshot({ path: `tests/e2e/shots/today-weather-night-${test.info().project.name}.png`, fullPage: true });
});

test('while the tracker follows the load the counters go by the miles driven', async ({ page }) => {
  await boot(page, [LIVE]);
  await expect.poll(() => page.evaluate(() => { const s = window.__store!.get(); return s.routeSource.kind === 'load' && s.profile !== null; }), { timeout: 20_000 }).toBe(true);
  const safety = page.getByRole('button', { name: 'I understand' });
  if (await safety.isVisible()) await page.getByRole('button', { name: 'Cancel' }).click();
  // the truck is 40 % of the way along the load's route: a made-up position given to the browser, then Start driving
  // (the app starts live navigation by itself on a live load, but with no position it had turned it off again)
  const at = await page.evaluate(() => {
    const p = window.__store!.get().profile!;
    const want = p.stats.totalDistance * 0.405;
    const q = p.points.find((x) => x.d >= want)!;
    return [q.lng, q.lat] as const;
  });
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ longitude: at[0], latitude: at[1], accuracy: 10 });
  await expect(async () => {
    await page.evaluate(() => {
      localStorage.setItem('ep:safety-ack', '1');
      // as the app does when it opens on Today during a live load: driving starts, the page stays
      if (window.__store!.get().liveMode === 'off') window.dispatchEvent(new CustomEvent('ep:start-nav', { detail: { showElevation: false } }));
    });
    expect(await page.evaluate(() => { const st = window.__store!.get(); return st.liveMode === 'gps' && st.progress !== null; })).toBe(true);
  }).toPass({ timeout: 20_000 });
  await expect(today(page).locator('.td-ct-note')).toBeHidden();
  await expect(today(page).locator('.td-line')).toContainText('mi to go');
  // the route's own elevation instead of a plain bar, the truck on it at 40 %
  await expect(today(page).locator('.td-terrain')).toBeVisible();
  await expect(today(page).locator('.td-meter')).toBeHidden();
  await expect.poll(async () => parseFloat(await today(page).locator('.td-terrain-dot').evaluate((d) => (d as HTMLElement).style.left))).toBeGreaterThan(39);
  await page.screenshot({ path: 'tests/e2e/shots/today-counters.png' });
});

test('with no loads: nothing live, nothing to do', async ({ page }) => {
  await boot(page, []);
  await expect(today(page)).toContainText('No live or upcoming load.');
  await expect(today(page)).toContainText('Nothing needs attention.');
});

test('Telegram login links open Weeks, and a reload stays there', async ({ page }) => {
  await boot(page, [LIVE], '/?debug&finance=1#tgWebAppData=x');
  await expect(page.locator('.ns-page[data-page="weeks"]')).toBeVisible();
  await expect(today(page)).toBeHidden();
  // the login is cleaned out of the address, the page it opened is kept
  await expect.poll(() => page.evaluate(() => location.search)).toContain('tab=weeks');
  expect(await page.evaluate(() => ({ finance: location.search.includes('finance'), hash: location.hash }))).toEqual({ finance: false, hash: '' });
  await page.reload();
  await expect(page.locator('.ns-page[data-page="weeks"]')).toBeVisible();
  await expect(today(page)).toBeHidden();
});

test('a wide screen: no large title, the live card at the top, and two columns', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop-chromium', 'desktop layout');
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, [LIVE, NORATE]);
  const live = today(page).getByRole('region', { name: 'Live load' });
  await expect(live).toBeVisible();
  await expect(today(page).locator('h1')).toHaveCount(0); // no "Today" title (owner, 2026-12-17)
  const card = await live.boundingBox();
  const attention = await today(page).locator('details.td-attention').boundingBox();
  const lastOther = await today(page).locator('.td-body').boundingBox();
  expect(card && attention && lastOther).toBeTruthy();
  expect(card!.y).toBeLessThan(120); // right under the top bar
  expect(card!.width).toBeGreaterThan(500);
  // Needs attention is in the rows card of the second column, beside the top
  expect(attention!.x).toBeGreaterThanOrEqual(card!.x + card!.width);
  expect(attention!.y + attention!.height).toBeLessThanOrEqual(lastOther!.y + lastOther!.height + 1);
  await page.screenshot({ path: 'tests/e2e/shots/today-wide.png' });
});

for (const theme of ['light', 'dark'] as const) {
  test(`Today is axe clean (${theme})`, async ({ page }) => {
    await boot(page, [LIVE, NORATE]);
    if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await expect(today(page).getByRole('region', { name: 'Live load' })).toBeVisible();
    await settled(page);
    const r = await new AxeBuilder({ page }).include('.ns-page[data-page="today"]').analyze();
    expect(r.violations).toEqual([]);
  });
}

test('pull down on Today refreshes: the bot is asked again; a short pull does nothing', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'a touch drag');
  let reads = 0;
  page.on('request', (r) => { if (r.url().startsWith(`${API}/loads`) && r.method() === 'GET') reads++; });
  await boot(page, [LIVE]);
  await expect(today(page).getByRole('region', { name: 'Live load' })).toBeVisible();
  const before = reads;
  const cdp = await page.context().newCDPSession(page);
  const drag = async (to: number): Promise<void> => {
    const x = 200, y0 = 160;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    for (let d = 10; d <= to; d += 10) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + d }] });
    if (to >= 80) await expect(page.locator('.ns-page[data-page="today"] .ns-ptr')).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await drag(30); // too short
  await page.clock.runFor(2_000);
  expect(reads).toBe(before);
  await drag(260);
  await expect.poll(() => reads).toBeGreaterThan(before);
  await page.clock.runFor(2_000);
  await expect(page.locator('.ns-page[data-page="today"] .ns-ptr')).toBeHidden();
});

test('the arrival shows the bot\'s traffic ETA (TomTom) once the truck\'s position is known', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('ep:times')) localStorage.setItem('ep:times', 'eastern'); });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  const asked: string[] = [];
  await boot(page, [LIVE], '/?debug', { fuel: true });
  await page.route(`${API}/eta**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    asked.push(r.request().url());
    // made-up answer: 2 h to go, 15 min of it traffic, 100 mi
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ eta: { source: 'tomtom', travelTimeS: 7200, trafficDelayS: 900, noTrafficS: 6300, lengthM: 160_934, arriveAt: 0, askedAt: 0 } }) });
  });
  const eta = today(page).getByRole('group', { name: 'Arrival' });
  await expect(eta).toBeVisible();
  await page.evaluate(() => window.__store!.set({ position: { lngLat: [-88.2, 42.6], accuracy: 5, heading: null, speed: 25, timestamp: Date.now() } }));
  // just the time on the tile (owner, 2026-12-17); where it is to, the traffic and the miles left are its tooltip
  await expect(eta).toHaveAttribute('title', /traffic \+15 min/, { timeout: 15_000 });
  await expect(eta).toHaveAttribute('title', /to [A-Z][a-z].*100 mi left/);
  // two hours from now, on Eastern time (Settings → Local times is off), on the 24-hour clock
  const want = await page.evaluate(() => new Date(Date.now() + 7_200_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York' }));
  await expect(eta.locator('.td-eta-time')).toHaveText(want);
  expect(asked).toHaveLength(1);
  const u = new URL(asked[0]!);
  expect(u.searchParams.get('from')).toBe('-88.20000,42.60000');
  expect(Number(u.searchParams.get('weightKg'))).toBeGreaterThan(10_000);
  expect(u.searchParams.get('maxMph')).toBe('69'); // the truck's normal cruising speed (Settings) caps TomTom's speeds
  await page.clock.runFor(5 * 60_000); // not asked again before 10 minutes
  expect(asked).toHaveLength(1);
});

test('on a phone with a status bar over the page, the map\'s buttons keep clear of it like the cards', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'a phone');
  // the Android app's WebView reports the status bar as the top safe area (the page draws under it: viewport-fit=cover)
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 32, bottom: 24 } } as never);
  await boot(page, [LIVE]);
  await page.locator('.nav-shell').getByRole('link', { name: 'Map' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const top = (sel: string) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top);
  await expect.poll(() => top('.side-panel')).toBeGreaterThanOrEqual(32);
  expect(await top('.maplibregl-ctrl-top-right > .maplibregl-ctrl')).toBeGreaterThanOrEqual(32);
});

// Owner, 2026-12-25: Google Maps and the scale weight from Today
test('Navigate opens Google Maps to the next stop; Add weight saves the live load\'s scale weight', async ({ page, context }) => {
  await boot(page, [LIVE, NORATE], '/?debug', { fuel: true });
  const nav = today(page).getByRole('link', { name: 'Navigate to Oak Creek in Google Maps' });
  await expect(nav).toBeVisible();
  await context.route('https://www.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'maps' }));
  const [maps] = await Promise.all([context.waitForEvent('page'), nav.click()]);
  await maps.waitForURL(/google\.com\/maps\/dir\//);
  const q = new URL(maps.url()).searchParams;
  expect(q.get('destination')).toMatch(/OAK CREEK/i);
  expect(q.get('dir_action')).toBe('navigate');
  await maps.close();

  const add = today(page).getByRole('button', { name: /^Add weight/ });
  await expect(add).toContainText('Jersey City');
  await today(page).locator('details.td-attention').scrollIntoViewIfNeeded();
  await add.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: 'tests/e2e/shots/today-weight.png' });
  await add.click();
  const sheet = page.getByRole('dialog', { name: 'Scale weight' });
  await sheet.getByRole('textbox').fill('78000');
  const sent = page.waitForRequest((r) => r.url().endsWith('/loads/T1/weight') && r.method() === 'POST');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(today(page).getByRole('button', { name: /^Weight · 78,000 lb/ })).toBeVisible();
  await page.clock.runFor(15_000); // the Undo window
  expect((await sent).postDataJSON()).toMatchObject({ scaleLbs: 78000 });
});

// Owner, 2026-12-25: each time on the clock of its place, one switch in Settings; the load's addresses and times on Today
test('Load details are above Needs attention; Local times puts each time on its place\'s clock', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('ep:times')) localStorage.setItem('ep:times', 'eastern'); });
  const DEN = { ...LIVE, pickedUpAt: '2026-12-08T13:00:00.000Z', delivery: stopOf('12-10-2026 08:00-14:00', '200 SAMPLE ST DENVER, CO 80202', '80202') };
  await boot(page, [DEN], '/?debug', { fuel: true });
  const details = today(page).getByRole('region', { name: 'Load details' });
  await expect(details).toContainText('Tue, Dec 8 · 8:00 AM EST');
  await expect(details).toContainText(JC);
  await expect(details).toContainText('Thu, Dec 10 · 8:00 AM – 2:00 PM MST');
  await expect(details).toContainText('200 SAMPLE ST DENVER, CO 80202');
  const box = (await details.boundingBox())!, att = (await today(page).locator('details.td-attention').boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(att.y + 1);
  await settled(page);
  expect((await new AxeBuilder({ page }).include('.td-ld').analyze()).violations).toEqual([]);
  await details.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'tests/e2e/shots/today-load-details.png' });
  const time = today(page).getByRole('group', { name: 'Arrival' }).locator('.td-eta-time');
  await expect(time).toHaveText('Thu 16:00'); // 2 PM in Denver, on Eastern time
  await today(page).getByRole('button', { name: 'Settings' }).click();
  const sw = page.getByRole('switch', { name: /^Local times/ });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toContainText('own time');
  await page.screenshot({ path: 'tests/e2e/shots/settings-local-times.png' });
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Today' }).click();
  await expect(time).toHaveText('Thu 14:00');
  await expect(details).toContainText('2:00 PM MST'); // the appointments are always the place's own
  await page.reload();
  await expect(time).toHaveText('Thu 14:00', { timeout: 15_000 }); // the choice is kept
});
