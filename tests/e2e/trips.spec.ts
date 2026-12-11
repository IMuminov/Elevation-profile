import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fuelView, mockMapNetwork } from './helpers';
import { hillTile } from './hillTile';

// Trip Part 6: the Trips view on the Fuel page. All network mocked; the recorded day is the synthetic "story" day
// (tests/fixtures/trip, scripts/make-trip-story-fixture.mjs): fuel stop, pickup, highway, fuel stop, delivery with detention.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const FX = 'tests/fixtures/trip/';
const story = JSON.parse(readFileSync(`${FX}story.json`, 'utf8')) as {
  places: Record<'pickup' | 'delivery', [number, number]>; fillups: unknown[]; load: unknown;
};
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
const feature = (name: string, city: string, c: [number, number]) =>
  ({ type: 'Feature', properties: { name, city, state: 'Texas', countrycode: 'US', osm_value: 'house' }, geometry: { type: 'Point', coordinates: c } });

test.use({ timezoneId: 'America/Chicago' });

/** Open-Meteo answer for the URL's points: westerly 8 m/s, 5 °C, 900 hPa, rain 15:00-17:00 UTC (synthetic). */
function openMeteoBody(url: string): unknown[] {
  const q = new URL(url).searchParams;
  const lats = (q.get('latitude') ?? '').split(','), lngs = (q.get('longitude') ?? '').split(',');
  const t0 = Date.parse(`${q.get('start_date')}T00:00:00Z`), t1 = Date.parse(`${q.get('end_date')}T23:00:00Z`);
  const times: string[] = [];
  for (let t = t0; t <= t1; t += 3_600_000) times.push(new Date(t).toISOString().slice(0, 16));
  const col = (f: (t: string) => number): number[] => times.map(f);
  return lats.map((lat, i) => ({
    latitude: Number(lat), longitude: Number(lngs[i]),
    hourly: {
      time: times, wind_speed_10m: col(() => 8), wind_direction_10m: col(() => 270), wind_gusts_10m: col(() => 12),
      temperature_2m: col(() => 5), precipitation: col((t) => (/T1[67]:00$/.test(t) ? 1.5 : 0)), surface_pressure: col(() => 900),
    },
  }));
}

async function boot(page: Page, opts: { geocoder?: 'ok' | 'down'; weather?: 'ok' | 'down' } = {}): Promise<string[]> {
  const asked: string[] = [];
  const weatherCalls: string[] = [];
  await page.route('**open-meteo.com/**', (r) => {
    weatherCalls.push(r.request().url());
    if (opts.weather === 'down') return r.fulfill({ status: 400, contentType: 'application/json', headers: cors, body: '{"error":true}' });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(openMeteoBody(r.request().url())) });
  });
  await page.route('**/mesonet.agron.iastate.edu/**', (r) => r.fulfill({ status: 400, headers: cors, body: 'down' }));
  await page.exposeFunction('__weatherCalls', () => weatherCalls.length);
  await page.clock.install({ time: new Date('2026-12-11T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  // rolling terrain under the track (the default mock is flat): gentle rolling hills, so the model has some grade to charge
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) => r.fulfill({ body: hillTile(), contentType: 'image/png', headers: cors }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const body = new URL(r.request().url()).pathname.endsWith('/trip/days') ? { tz: 'America/Chicago', days: [] } : { loads: [story.load], fuelups: story.fillups };
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
  });
  await page.route('**/photon.komoot.io/api/**', (r) => {
    asked.push(new URL(r.request().url()).searchParams.get('q') ?? '');
    if (opts.geocoder === 'down') return r.fulfill({ status: 500, body: 'down', headers: cors });
    const q = asked[asked.length - 1]!;
    const f = /amarillo/i.test(q) ? feature('100 N Main St', 'Amarillo', story.places.pickup) : feature('200 Airport Rd', 'Wichita Falls', story.places.delivery);
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ type: 'FeatureCollection', features: [f] }) });
  });
  await page.route('**/nominatim.openstreetmap.org/**', (r) => r.fulfill({ status: 500, body: 'down', headers: cors }));
  await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  return asked;
}

async function openTrips(page: Page, rail: boolean, files: string[] = [`${FX}trip-story-2026-12-09.zip`]): Promise<void> {
  await page.goto(`/?debug${rail ? '&tab=fuel' : ''}`);
  if (!rail) await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Fuel' }).click();
  await expect(page.locator('.fuel-page')).toBeVisible();
  await fuelView(page, 'Recorded');
  await page.locator('.tr-card input[type=file]').first().setInputFiles(files);
  await expect(page.getByRole('article', { name: 'Recorded day Wed, Dec 9' })).toBeVisible();
  await fuelView(page, 'Trips');
}

const bigEnough = async (...els: Locator[]): Promise<void> => {
  for (const el of els) for (const b of await el.all()) {
    const box = (await b.boundingBox())!;
    expect(box.height, await b.innerText()).toBeGreaterThanOrEqual(43.5);
  }
};

async function checkTrip(page: Page, shot: string): Promise<void> {
  const trips = page.locator('.tr-trips');
  await expect(trips.getByRole('button', { name: /Dec 9 · 11\d mi|Dec 9 · 20\d mi/ })).toHaveAttribute('aria-pressed', 'true');

  // figures, each labelled measured or estimated
  const figures = page.getByRole('region', { name: 'Trip figures' });
  await expect(figures).toContainText('Miles driven');
  await expect(figures).toContainText(/20\d(\.\d)? mi|2\d\d mi/);
  await expect(figures.locator('.tr-tile').filter({ hasText: 'Cruise speed' })).toContainText(/7[01]\.\d mph GPS/);
  await expect(figures.locator('.tr-tile').filter({ hasText: 'Cruise speed' })).toContainText('on the dash (estimated');
  const idle = figures.locator('.tr-tile').filter({ hasText: 'Idle time' });
  await expect(idle).toContainText('Estimated');
  await expect(idle.locator('.tr-tile-value')).toContainText(/min/);
  await expect(figures.locator('.tr-tile').filter({ hasText: 'Harsh events' }).locator('.tr-tile-value')).toContainText(/^3 /);
  expect(await figures.locator('.tr-tile').count()).toBe(6);
  for (const t of await figures.locator('.tr-tile').all()) await expect(t.locator('.tr-tag')).toHaveText(/Measured|Estimated/);

  // timeline: one row, four numbered stops with their kinds
  const timeline = page.getByRole('region', { name: 'Timeline' });
  await expect(timeline.getByRole('img', { name: /Wed, Dec 9: 4 stops/ })).toBeVisible();
  const stops = timeline.getByRole('list', { name: 'Stops' }).getByRole('listitem');
  await expect(stops).toHaveCount(4);
  await expect(stops.nth(0)).toContainText('Fuel stop · 95.5 gal · Pilot, Amarillo TX');
  await expect(stops.nth(1)).toContainText('Pickup · Amarillo, TX');
  await expect(stops.nth(1)).toContainText('(load 4471)');
  await expect(stops.nth(1)).toContainText('Engine on 12 min, off 1 h 08 min (estimated from the phone\'s vibration)');
  await expect(stops.nth(3)).toContainText('Delivery · Wichita Falls, TX');
  await expect(stops.nth(3)).toContainText('3 h 10 min');
  await expect(timeline).toContainText('Cruise');

  // fill-up intervals: the measured one is usable, the date-only one is shown but not used
  const intervals = page.getByRole('region', { name: 'Fill-up intervals' });
  await expect(intervals.getByText('✓ Usable for calibration')).toHaveCount(1);
  await expect(intervals).toContainText('Not used');
  await expect(intervals).toContainText('date only');
  await expect(intervals.locator('tbody tr')).toHaveCount(2);
  await expect(intervals.locator('tr.tr-ok')).toContainText(/6\.9\d|7\.0\d/);

  // detention: delivery went over the two free hours, with a copy button
  const det = page.getByRole('article', { name: 'Delivery Wichita Falls, TX' });
  await expect(det).toContainText(/Detention 1 h 1\d min|Detention 1 h 0\d min/);
  await expect(det.locator('.tr-pre')).toContainText(/Arrived: Dec 9, 2026, (12:59|1:00) PM/);
  await expect(page.getByRole('article', { name: 'Pickup Amarillo, TX' })).toContainText('within free time');

  // weather (Part 7): from the model, labelled estimated, credited, and a wind row under the timeline bar
  const weather = page.getByRole('region', { name: 'Weather' });
  await expect(weather).toContainText('Wind at the truck');
  await expect(weather.locator('.tr-tile').filter({ hasText: 'Wind at the truck' })).toContainText(/13 mph/); // 8 m/s × 0.74 = 5.9 m/s ≈ 13 mph
  await expect(weather.locator('.tr-tile').filter({ has: page.locator('.tr-tile-label', { hasText: /^Temperature$/ }) })).toContainText('41°F');
  await expect(weather.locator('.tr-tile').filter({ hasText: 'Air density' })).toContainText(/1\.\d{3} kg\/m³/);
  await expect(weather.locator('.tr-tile').filter({ hasText: 'Wet road' })).toContainText(/min/);
  for (const t of await weather.locator('.tr-tile').all()) await expect(t.locator('.tr-tag')).toHaveText('Estimated');
  await expect(weather.getByRole('link', { name: 'Open-Meteo.com' })).toBeVisible();
  await expect(timeline.getByRole('img', { name: /Weather under the bar\./ })).toHaveAttribute('aria-label', /wind \d+(\.\d)? mph from the W, 41°F/);
  expect(await page.evaluate(() => (window as unknown as { __weatherCalls(): Promise<number> }).__weatherCalls())).toBeGreaterThan(0);

  // where the fuel went (Part 8): measured next to modelled, parts that add up, everything modelled is Estimated
  const model = page.getByRole('region', { name: 'Where the fuel went' });
  await expect(model.getByRole('article', { name: /The selected days/ })).toBeVisible();
  const card = model.getByRole('article', { name: /Between two fill-ups/ });
  await expect(card).toContainText('Measured');
  await expect(card).toContainText('from your fill-up log');
  await expect(card).toContainText(/Model vs measured/);
  await expect(card).toContainText('/gal');
  for (const name of ['Baseline', 'Terrain', 'Wind and weather', 'Idle', 'Speed over 72 mph', 'Stop-and-go']) await expect(card.getByRole('rowheader', { name: new RegExp(name) })).toBeVisible();
  await expect(card.getByRole('rowheader', { name: /Modelled total/ })).toContainText('Estimated');
  const gal = async (r: Locator): Promise<number> => Number((await r.locator('td').first().innerText()).replace(/[+,]/g, '').replace('−', '-'));
  let sum = 0;
  for (const name of ['Baseline', 'Terrain', 'Wind and weather', 'Idle', 'Speed over 72 mph', 'Stop-and-go']) sum += await gal(card.locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: new RegExp(name) }) }));
  expect(Math.abs(sum - (await gal(card.locator('tfoot tr'))))).toBeLessThan(0.051);
  await expect(model.locator('.tr-wf-measured .tr-tag')).toHaveText('Measured');
  expect(await model.locator('.tr-wf-modelled .tr-tag').count()).toBe(await model.getByRole('article').count());

  await bigEnough(trips.locator('button:visible'));
  await page.screenshot({ path: `tests/e2e/shots/${shot}-top.png` });
  await figures.scrollIntoViewIfNeeded();
  await timeline.screenshot({ path: `tests/e2e/shots/${shot}-timeline.png` });
  await intervals.screenshot({ path: `tests/e2e/shots/${shot}-intervals.png` });
  await det.screenshot({ path: `tests/e2e/shots/${shot}-detention.png` });
  await weather.scrollIntoViewIfNeeded();
  await weather.screenshot({ path: `tests/e2e/shots/${shot}-weather.png` });
  await model.locator('h2').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `tests/e2e/shots/${shot}-model.png` });
}

async function axe(page: Page): Promise<void> {
  const r = await new AxeBuilder({ page }).include('.tr-trips').analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

/** Trip Part 9: calibration. Synthetic only: the one real-looking interval is the story day's; 14 more are made from it (±8 % fuel). */
/** A tall card under the sticky header and bottom bar: capture the viewport (top of the card, then further down), not the element. */
async function shootCard(page: Page, card: Locator, path: string): Promise<void> {
  await card.scrollIntoViewIfNeeded();
  await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -70));
  await page.screenshot({ path: `${path}.png` });
  await page.evaluate(() => window.scrollBy(0, Math.round(window.innerHeight * 0.75)));
  await page.screenshot({ path: `${path}-2.png` });
}

async function calibrationFlow(page: Page, rail: boolean, shot: string): Promise<void> {
  await boot(page);
  await openTrips(page, rail);
  const cal = page.getByRole('region', { name: 'Calibration' });
  await expect(cal).toContainText('1 of 15 good intervals so far');
  await expect(cal).toContainText('14 more needed; until then the model keeps using its priors');
  const sw = cal.getByRole('switch', { name: 'Use the calibrated truck profile' });
  await expect(sw).toBeDisabled();
  await expect(cal.getByRole('table')).toBeVisible(); // a preview of what one interval says
  await expect(cal).toContainText('a preview, not applied');
  const model = page.getByRole('region', { name: 'Where the fuel went' });
  await expect(model.getByRole('article', { name: /Between two fill-ups/ })).toContainText('Honest accuracy');
  await expect(model.getByRole('article', { name: /Between two fill-ups/ })).toContainText('(priors)');
  await shootCard(page, cal, `tests/e2e/shots/${shot}-calib-1of15`);

  // the saved row, copied 14 times with other fuel: the calibration must survive a reload and not be recomputed
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ep:trip-calibration') ?? 'null') as { rows: Record<string, { key: string; x: number[]; measuredGal: number; fromTs: number; toTs: number }> });
  const rows = Object.values(saved.rows);
  expect(rows).toHaveLength(1);
  const more: Record<string, unknown> = {};
  for (let i = 0; i < 14; i++) {
    const key = `synthetic${i}>synthetic${i + 1}`;
    more[key] = { ...rows[0], key, fromTs: i * 1e6, toTs: (i + 1) * 1e6, measuredGal: rows[0]!.x.reduce((t, v) => t + v, 0) * (1.1 + ((i % 5) - 2) * 0.04) };
  }
  await page.evaluate((m) => {
    const cur = JSON.parse(localStorage.getItem('ep:trip-calibration') ?? '{}') as { rows: object };
    localStorage.setItem('ep:trip-calibration', JSON.stringify({ ...cur, rows: { ...cur.rows, ...m } }));
  }, more);
  await page.reload();
  if (!rail) await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Fuel' }).click();
  await fuelView(page, 'Trips');
  await expect(cal).toContainText('15 of 15 good intervals so far');
  await expect(cal).toContainText('enough to calibrate');
  await expect(sw).toBeEnabled();
  await expect(sw).not.toBeChecked();
  await expect(cal).toContainText('Off: the fuel model above runs with the priors');
  for (const name of ['Air drag', 'Rolling resistance', 'Climbing', 'Speeding up', 'Idling', 'Engine base load']) await expect(cal.getByRole('rowheader', { name: new RegExp(name) })).toBeVisible();
  await expect(cal.getByRole('table')).toContainText('gal/h');
  await expect(cal).toContainText(/Model vs measured over 15 intervals: priors off by \d+\.\d %/);
  await expect(cal).toContainText('honest accuracy after calibration');

  // the owner's switch: on → the model runs calibrated; it survives another reload
  await sw.check();
  await expect(cal).toContainText('On: the fuel model above runs with the fitted values');
  await expect(model.getByRole('article', { name: /Between two fill-ups/ })).toContainText('(calibrated)');
  await expect(model.getByRole('article', { name: /Between two fill-ups/ })).toContainText(/Honest accuracy [+−]?\d+ %/);
  await page.reload();
  if (!rail) await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Fuel' }).click();
  await fuelView(page, 'Trips');
  await expect(sw).toBeChecked();
  await expect(model.getByRole('article', { name: /Between two fill-ups/ })).toContainText('(calibrated)');
  await expect(page.getByRole('region', { name: 'Fill-up intervals' })).toBeVisible();

  const targets = cal.locator('button:visible, .tr-calib-label');
  for (const t of await targets.all()) expect((await t.boundingBox())!.height, await t.innerText()).toBeGreaterThanOrEqual(43.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await cal.scrollIntoViewIfNeeded();
  await shootCard(page, cal, `tests/e2e/shots/${shot}-calib-on`);
  await axe(page);
  await page.locator('.tk-theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await axe(page);
  await shootCard(page, cal, `tests/e2e/shots/${shot}-calib-on-dark`);
  await shootCard(page, model.getByRole('article', { name: /Between two fill-ups/ }), `tests/e2e/shots/${shot}-calib-card-dark`);

  // forget: two taps, then it is back to the priors and the count starts over
  await cal.getByRole('button', { name: 'Forget saved calibration' }).click();
  await cal.getByRole('button', { name: 'Tap again to forget everything saved' }).click();
  await expect(page.getByText('The saved calibration was forgotten.')).toBeVisible();
  await expect(cal).toContainText(/[01] of 15 good intervals so far/);
  await expect(sw).toBeDisabled();
}

/** Trip Part 10: week and money, cost of a load, the costs the owner types (kept over a reload). */
async function insightsFlow(page: Page, rail: boolean, shot: string): Promise<void> {
  await boot(page);
  await openTrips(page, rail);
  const week = page.getByRole('region', { name: 'Weekly insights' });
  await expect(week.getByRole('article', { name: /Week Dec 7 – 13/ })).toBeVisible();
  await expect(week).toContainText(/\d\.\d mpg \(ground\) vs \d\.\d baseline/);
  await expect(week).toContainText('1 day recorded');
  await expect(week).toContainText('Fixed costs are 0 until you enter them');
  await expect(week.getByText('Break-even rate', { exact: true })).toHaveCount(1);
  for (const t of await week.locator('.tr-tag').all()) await expect(t).toHaveText(/Measured|Estimated|Entered|Load board/);

  const load = page.getByRole('region', { name: 'Cost per load' }).getByRole('article', { name: 'Load 4471' });
  await expect(load).toContainText('loaded +',);
  await expect(load).toContainText('$1,800');
  await expect(load).toContainText('Net after the cut, those and tolls');
  await expect(load).toContainText('Company cut (12 %)');
  await expect(load).toContainText('Per hour');
  await load.getByLabel('Tolls paid on this load ($)').fill('25');
  await load.getByLabel('Tolls paid on this load ($)').press('Enter');
  await expect(week.getByText('Tolls', { exact: true }).locator('xpath=following-sibling::dd[1]')).toContainText('$25');

  const form = page.getByRole('region', { name: 'Costs you enter' });
  await form.getByLabel('Insurance ($ per week)').fill('700');
  await form.getByLabel('Insurance ($ per week)').press('Enter');
  await form.getByLabel('Maintenance reserve ($ per mile)').fill('0.12');
  await form.getByLabel('Maintenance reserve ($ per mile)').press('Enter');
  await expect(week).toContainText(/Fixed costs.*\((the whole week|\d days? of 7 so far)\)/);
  await expect(week).not.toContainText('Fixed costs are 0 until');
  await expect(week.getByText('Break-even rate', { exact: true }).locator('xpath=following-sibling::dd[1]')).toContainText(/\$\d+\.\d\d per loaded mile/);
  await expect(week).toContainText(/Loads delivered this week paid \$\d+\.\d\d per loaded mile (under|over) the break-even rate/);
  await form.getByLabel('Truck payment ($ per week)').fill('abc');
  await form.getByLabel('Truck payment ($ per week)').press('Enter');
  await expect(page.getByText('Enter a dollar amount, 0 or more.')).toBeVisible();

  await page.reload();
  if (!rail) await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Fuel' }).click();
  await fuelView(page, 'Trips');
  await expect(page.getByRole('region', { name: 'Costs you enter' }).getByLabel('Insurance ($ per week)')).toHaveValue('700');
  await expect(page.getByRole('region', { name: 'Cost per load' }).getByLabel('Tolls paid on this load ($)')).toHaveValue('25');

  for (const el of await page.locator('.tr-input').all()) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shootCard(page, week, `tests/e2e/shots/${shot}-money`);
  await shootCard(page, page.getByRole('region', { name: 'Cost per load' }), `tests/e2e/shots/${shot}-load-cost`);
  await axe(page);
  await page.locator('.tk-theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await axe(page);
  await shootCard(page, page.getByRole('region', { name: 'Weekly insights' }), `tests/e2e/shots/${shot}-money-dark`);
  await shootCard(page, page.getByRole('region', { name: 'Costs you enter' }), `tests/e2e/shots/${shot}-costs-dark`);
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

  test('the story day: timeline, figures, intervals, detention with Copy; axe clean in light and dark', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const asked = await boot(page);
    await openTrips(page, false);
    await expect(page.locator('.fp-recorded')).toBeHidden();
    await checkTrip(page, 'trips-phone');
    // pickup and delivery, the street address found at once (no ZIP fallback); the Loads page's own fuel job asks the same two
    expect(new Set(asked).size).toBe(2);
    expect(asked.length).toBeLessThanOrEqual(4);
    // all six chips fit on the phone, wrapped in two rows
    for (const chip of await page.locator('.fp-seg .tk-chip').all()) expect(await chip.evaluate((b) => b.scrollWidth <= b.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const det = page.getByRole('article', { name: 'Delivery Wichita Falls, TX' });
    await det.getByRole('button', { name: /Copy the delivery detention text/ }).click();
    await expect(page.getByText('Copied.')).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain('Delivery — load 4471, Wichita Falls, TX');
    expect(text).toContain('Detention: 1 h');

    await axe(page);
    await page.locator('.tk-theme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await axe(page);
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-dark-top.png' });
    await page.getByRole('region', { name: 'Fill-up intervals' }).screenshot({ path: 'tests/e2e/shots/trips-phone-dark-intervals.png' });
    await page.getByRole('region', { name: 'Where the fuel went' }).locator('h2').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-dark-model.png' });
  });

  test('calibration: 1 of 15, then 15 of 15 with the switch, kept over reloads', async ({ page }) => { await calibrationFlow(page, false, 'trips-phone'); });

  test('money: week card, cost of a load, typed costs kept over a reload', async ({ page }) => { await insightsFlow(page, false, 'trips-phone'); });

  test('Show track on map draws the day and switches to the map', async ({ page }) => {
    await boot(page);
    await openTrips(page, false);
    await page.getByRole('button', { name: 'Show track on map' }).click();
    await expect(page.locator('.fuel-page')).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__map!.getSource('trip-track') !== undefined && window.__map!.getLayer('trip-track') !== undefined)).toBe(true);
  });

  test('the geocoder is down: a toast, the loads are not matched, and the view stays usable', async ({ page }) => {
    await boot(page, { geocoder: 'down' });
    // toasts last 4 s and a loaded machine can be slow to get here: record every toast as it appears
    await page.addInitScript(() => {
      const seen: string[] = ((window as unknown as { __toasts: string[] }).__toasts = []);
      new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach((n) => { if (n instanceof HTMLElement && n.classList.contains('toast')) seen.push(n.textContent ?? ''); }); })
        .observe(document, { childList: true, subtree: true });
    });
    await openTrips(page, false);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts.join('|')), { timeout: 30_000 }).toContain('could not be looked up'); // up to 3 failing queries per stop, so it can take a while
    await expect(page.getByRole('list', { name: 'Stops' }).getByRole('listitem')).toHaveCount(4);
    await expect(page.getByRole('region', { name: 'Detention' })).toContainText('No pickup or delivery of a saved load was found');
    await expect(page.getByRole('region', { name: 'Things to check' })).toContainText('no stop found');
    await expect(page.getByRole('region', { name: 'Fill-up intervals' }).locator('tbody tr')).toHaveCount(2);
  });

  test('the weather is down: a toast, a card with Try again, and the rest of the trip is unaffected', async ({ page }) => {
    await boot(page, { weather: 'down' });
    await openTrips(page, false);
    await expect(page.getByRole('alert').filter({ hasText: 'weather could not be loaded' })).toBeVisible();
    const card = page.getByRole('region', { name: 'Weather' });
    await expect(card).toContainText('The weather could not be loaded');
    await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Stops' }).getByRole('listitem')).toHaveCount(4);
    await expect(page.getByRole('region', { name: 'Timeline' }).getByRole('img', { name: /Weather under the bar/ })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Where the fuel went' })).toContainText('Modelled total'); // the model's redraw replaces the card: let it settle
    await bigEnough(page.getByRole('region', { name: 'Weather' }).getByRole('button'));
    await new AxeBuilder({ page }).include('.tr-trips').analyze().then((r) => expect(r.violations).toEqual([]));
    await card.screenshot({ path: 'tests/e2e/shots/trips-phone-weather-down.png' });
  });

  test('the phone logged the weather all day (app 0.3.0): its readings are used and Open-Meteo history is not asked', async ({ page }) => {
    await boot(page);
    // trip-2026-12-09-weather.csv: a reading every 15 min along the story track, 4 m/s from the north, -2 °C (synthetic)
    await openTrips(page, false, [`${FX}trip-story-2026-12-09.zip`, `${FX}trip-2026-12-09-weather.csv`]);
    const weather = page.getByRole('region', { name: 'Weather' });
    await expect(weather.locator('.tr-tile').filter({ has: page.locator('.tr-tile-label', { hasText: /^Temperature$/ }) })).toContainText('28°F');
    await expect(weather).toContainText('logged by the phone every 15 min');
    await expect(weather.locator('.tr-tile').filter({ hasText: 'Wind at the truck' })).toContainText(/6\.\d mph|7 mph/); // 4 m/s × 0.74 ≈ 6.6 mph
    await expect(weather.getByRole('link', { name: 'Open-Meteo.com' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Timeline' }).getByRole('img', { name: /Weather under the bar\./ })).toHaveAttribute('aria-label', /from the N, 28°F/);
    expect(await page.evaluate(() => (window as unknown as { __weatherCalls(): Promise<number> }).__weatherCalls())).toBe(0);
    await expect(page.getByRole('region', { name: 'Where the fuel went' })).toContainText('Modelled total');
    await weather.scrollIntoViewIfNeeded();
    await weather.screenshot({ path: 'tests/e2e/shots/trips-phone-weather-live.png' });
  });

  test('with no recorded days it says so and offers Recorded', async ({ page }) => {
    await boot(page);
    await page.goto('/?debug');
    await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Fuel' }).click();
    await fuelView(page, 'Trips');
    await expect(page.locator('.tr-trips').getByRole('button', { name: 'Open Recorded' })).toBeVisible();
    await page.getByRole('button', { name: 'Open Recorded' }).click();
    await expect(page.locator('.tr-card')).toBeVisible();
  });
});

test.describe('iPad', () => {
  test.use({ viewport: { width: 1194, height: 834 }, deviceScaleFactor: 2 });

  test('calibration: 1 of 15, then 15 of 15 with the switch, kept over reloads', async ({ page }) => { await calibrationFlow(page, true, 'trips-ipad'); });

  test('money: week card, cost of a load, typed costs kept over a reload', async ({ page }) => { await insightsFlow(page, true, 'trips-ipad'); });

  test('the rail layout shows the Trips view beside the others; axe clean in light and dark', async ({ page }) => {
    await boot(page);
    await openTrips(page, true);
    await checkTrip(page, 'trips-ipad');
    await expect(page.locator('.fp-weeks')).toBeVisible();
    await axe(page);
    await page.locator('.tk-theme').click();
    await axe(page);
    await page.getByRole('region', { name: 'Timeline' }).screenshot({ path: 'tests/e2e/shots/trips-ipad-dark-timeline.png' });
    await page.getByRole('region', { name: 'Where the fuel went' }).locator('h2').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'tests/e2e/shots/trips-ipad-dark-model.png' });
  });
});
