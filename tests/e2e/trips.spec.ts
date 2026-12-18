import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockMapNetwork, openAdvanced, openSettings, tripsView } from './helpers';
import { hillTile } from './hillTile';

// Trip Part 6: the recorded days, on Weeks → Data → Recorded days since docs/WEEKS_TRIPS_PLAN.md Part 12. All network mocked; the recorded day is the synthetic "story" day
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

const WEEKS = '.ns-page[data-page="weeks"]';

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

async function boot(page: Page, opts: { withHistory?: boolean; geocoder?: 'ok' | 'down'; weather?: 'ok' | 'down' } = {}): Promise<string[]> {
  const asked: string[] = [];
  const weatherCalls: string[] = [];
  await page.route('**open-meteo.com/**', (r) => {
    weatherCalls.push(r.request().url());
    if (opts.weather === 'down') return r.fulfill({ status: 400, contentType: 'application/json', headers: cors, body: '{"error":true}' });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(openMeteoBody(r.request().url())) });
  });
  await page.route('**/mesonet.agron.iastate.edu/**', (r) => r.fulfill({ status: 400, headers: cors, body: 'down' }));
  await page.exposeFunction('__weatherCalls', () => weatherCalls.length);
  // the history test counts the story's load as closed: with no Delivered tap that is 72 h after its appointment (src/work/held.ts)
  await page.clock.install({ time: new Date(opts.withHistory ? '2026-12-14T15:00:00Z' : '2026-12-11T15:00:00Z') });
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
  // the ZIP centres too: "the geocoder is down" means no lookup answers (this one was reaching the real service)
  await page.route('**/api.zippopotam.us/**', (r) => r.fulfill({ status: 500, body: 'down', headers: cors }));
  await page.addInitScript((withHistory) => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: withHistory ? btoa(JSON.stringify({ id: '810' })) : 'abc' })), !!opts.withHistory);
  return asked;
}

/** Weeks → Data → Recorded days (the Days list, then the import and the bot check). */
async function goFuel(page: Page): Promise<void> {
  await tripsView(page, 'Days');
}
async function darkTheme(page: Page): Promise<void> {
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; window.dispatchEvent(new Event('ep:theme')); });
}

async function openTrips(page: Page, _rail: boolean, files: string[] = [`${FX}trip-story-2026-12-09.zip`]): Promise<void> {
  await page.goto('/?debug&tab=weeks');
  const screen = await tripsView(page, 'Recorded');
  await screen.locator('input[type=file]').setInputFiles(files);
  await expect(page.locator('.tr-card').getByRole('article')).toHaveCount(1);
}

/** The Day screen: pushed over the page on a phone, already in the right pane on iPad. */
async function openDay(page: Page): Promise<void> {
  const first = page.locator('.fp-days-master .ns-row-btn').first();
  await expect(first).toBeVisible();
  if (await page.locator('.fp-days-view.is-split').count() === 0) await first.click();
  await expect(page.getByRole('group', { name: 'The day in figures' })).toBeVisible();
}
/** A row of "More about this day" (or any list) → the screen it opens. */
async function openRow(page: Page, name: RegExp | string): Promise<void> {
  await page.getByRole('button', { name: typeof name === 'string' ? new RegExp(`^${name}`) : name }).first().click();
}
/** The screen on top of the stack (a pushed screen carries its own title as a region name, so inner regions are looked up inside it). */
const top = (page: Page): Locator => page.locator('.ns-layer:not([inert]) .ns-layer-body, .ns-split-detail .ns-stack-base:not([inert])').last();
const back = async (page: Page): Promise<void> => { await page.goBack(); };
/**
 * D2: is every element in `loc` painted on top at its centre? `inert` is lifted for the check (a covered screen is
 * inert, and inert parts may be skipped by hit-testing), so whatever paints highest at that point is what is found.
 */
async function uncovered(page: Page, loc: Locator): Promise<void> {
  await page.waitForTimeout(350); // the push slides in over 250 ms
  // polled: on a busy machine the slide can run late
  const covered = () => loc.evaluateAll((els) => {
    const inert = [...document.querySelectorAll('[inert]')];
    inert.forEach((n) => n.removeAttribute('inert'));
    const bad = els.filter((el) => {
      // off screen, elementFromPoint finds nothing: an earlier step (focusing the chart) can leave the screen scrolled
      el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !hit || !(el === hit || el.contains(hit));
    }).map((el) => el.textContent?.trim().slice(0, 40) ?? el.className);
    inert.forEach((n) => n.setAttribute('inert', ''));
    return bad;
  });
  await expect.poll(covered, { message: 'painted over by the screen beneath', timeout: 5_000 }).toEqual([]);
}
/** D2: the stop markers of a covered screen's timeline must not show through the screen on top. */
async function noMarkersShowThrough(page: Page): Promise<void> {
  await page.waitForTimeout(350);
  const through = await page.evaluate(() => {
    const inert = [...document.querySelectorAll('[inert]')];
    inert.forEach((n) => n.removeAttribute('inert'));
    const n = [...document.querySelectorAll<HTMLElement>('.tr-p')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
      const x = Math.min(Math.max(r.x + r.width / 2, 0), innerWidth - 1);
      const y = Math.min(Math.max(r.y + r.height / 2, 0), innerHeight - 1);
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (hit === el || el.contains(hit));
    }).length;
    inert.forEach((e) => e.setAttribute('inert', ''));
    return n;
  });
  expect(through, 'timeline markers painted over the Stops screen').toBe(0);
}
/** Opens the "How this is worked out" sheet on the screen and returns its text, then closes it. */
async function infoText(page: Page): Promise<string> {
  await page.getByRole('button', { name: /^How this is worked out/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'How this is worked out' });
  await expect(sheet).toBeVisible();
  const text = await sheet.innerText();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  return text;
}
async function openInterval(page: Page): Promise<void> {
  await openRow(page, 'Where the fuel went');
  await openRow(page, 'Between two fill-ups');
  await expect(page.getByRole('article', { name: /Between two fill-ups/ })).toBeVisible();
}

const bigEnough = async (...els: Locator[]): Promise<void> => {
  for (const el of els) for (const b of await el.all()) {
    const box = (await b.boundingBox())!;
    expect(box.height, await b.innerText()).toBeGreaterThanOrEqual(43.5);
  }
};

async function axe(page: Page, scope = WEEKS): Promise<void> {
  const r = await new AxeBuilder({ page }).include(scope).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

async function checkTrip(page: Page, shot: string): Promise<void> {
  // Days: one row per recorded day; the newest is picked
  const rows = page.locator('.fp-days-master .ns-row-btn');
  await expect(rows.first()).toContainText('Wed, Dec 9');
  await expect(rows.first()).toContainText(/20\d(\.\d)? mi|2\d\d mi/);
  await openDay(page);

  // Day screen: four tiles, the timeline, a row of stop chips
  const tiles = page.getByRole('group', { name: 'The day in figures' });
  await expect(tiles.locator('.ns-tile')).toHaveCount(4);
  await expect(tiles.locator('.ns-tile').filter({ hasText: 'Driven' })).toContainText(/20\d(\.\d)? mi|2\d\d mi/);
  await expect(tiles.locator('.ns-tile').filter({ hasText: 'Cruise' })).toContainText(/7[01]\.\d mph GPS/);
  await expect(tiles.locator('.ns-tile').filter({ hasText: 'Cruise' })).toContainText(/≈ 7\d mph dash/);
  await expect(tiles.locator('.ns-tile').filter({ hasText: 'Idle' }).locator('.ns-tile-v')).toContainText(/≈ .*min/);
  await expect(tiles.locator('.ns-tile').filter({ has: page.locator('.ns-tile-l', { hasText: /^Fuel$/ }) })).toContainText(/(\d\.\d mpg)/);
  const timeline = page.getByRole('region', { name: 'Timeline' });
  await expect(timeline.getByRole('img', { name: /Wed, Dec 9: 4 stops/ })).toBeVisible();
  await expect(timeline.getByRole('img', { name: /Weather under the bar\./ })).toHaveAttribute('aria-label', /wind \d+(\.\d)? mph from the W, 5°C/); // Part 7: the wind row
  await expect(page.getByRole('list', { name: 'Stop summary' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('list', { name: 'Stop summary' }).locator('.fp-chip-warn')).toHaveCount(1); // the delivery ran into detention
  await expect(timeline.getByRole('list', { name: 'Legend' })).toHaveCount(0);
  // G7: one time axis: the activity strip in three classes with a key, the speed line and the altitude area beneath it
  await expect(timeline.getByRole('img', { name: /Wed, Dec 9: 4 stops/ })).toHaveAttribute('aria-label', /Driving \d+ h.*held 3 h 10 min at 1 stop\./);
  await expect(timeline.locator('.tr-dc-act .tr-act-held')).toHaveCount(1);
  await expect(timeline.locator('.tr-dc-act .tr-act-stop')).toHaveCount(3);
  await expect(timeline.getByRole('img', { name: /^Speed from GPS: top \d+ mph$/ })).toBeVisible();
  const key = timeline.getByRole('list', { name: 'Key' });
  await expect(key.getByRole('listitem')).toHaveText([/^Driving · \d+ h/, /^Stopped · /, /^Held 2 h or more · 3 h 10 min$/, 'Speed (GPS)', /^Altitude/]);
  const plots = timeline.locator('.tr-dc-plots').first();
  await expect(timeline.getByRole('group', { name: /^Wed, Dec 9: move along the day with the arrow keys$/ })).toHaveAttribute('tabindex', '0');
  await timeline.locator('.tr-dc-act .tr-act-held').hover();
  await expect(plots.locator('.viz-tip')).toBeVisible();
  await expect(plots.locator('.viz-tip')).toContainText(/(AM|PM) · .*Held 2 h or more · stop 4$/);
  await plots.focus();
  await page.keyboard.press('Home');
  await expect(plots.locator('.viz-tip')).toContainText(/(AM|PM)/);
  await expect(plots.locator('[aria-live="polite"]')).toContainText(/(AM|PM)/); // keyboard moves are read out
  await page.mouse.move(0, 0);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => (window as unknown as { __weatherCalls(): Promise<number> }).__weatherCalls())).toBeGreaterThan(0);
  // the subtitles of More about this day
  await expect(page.getByRole('button', { name: /^Stops/ })).toContainText(/4 stops · 1 detention \(1 h/);
  await expect(page.getByRole('button', { name: /^Weather/ })).toContainText(/13 mph (tail|head)wind · 5°C/);
  await expect(page.getByRole('button', { name: /^Fill-up intervals/ })).toContainText('1 usable of 2');
  await expect(page.getByRole('button', { name: /^Driving/ })).toContainText(/3 harsh events/);
  await expect(page.getByRole('button', { name: /^Where the fuel went/ })).toContainText(/gal/);
  await bigEnough(page.locator('.fp-days-view button:visible'));
  // D2: the tiles' values and the screen's own bar are not painted over by the page beneath
  await uncovered(page, tiles.locator('.ns-tile-v'));
  await uncovered(page, page.locator('.ns-layer:not([inert]) .ns-layer-bar > *'));
  await page.screenshot({ path: `tests/e2e/shots/${shot}-day.png` });

  // Stops: the numbered list and the detention blocks with Copy
  await openRow(page, 'Stops');
  const stops = page.getByRole('list', { name: 'Stops' }).getByRole('listitem');
  await expect(stops).toHaveCount(4);
  await expect(stops.nth(0)).toContainText('Fuel stop · 95.5 gal · Pilot, Amarillo TX');
  await expect(stops.nth(1)).toContainText('Pickup · Amarillo, TX');
  await expect(stops.nth(1)).toContainText('(load 4471)');
  await expect(stops.nth(1)).toContainText('Engine on 12 min, off 1 h 08 min (estimated from the phone\'s vibration)');
  await expect(stops.nth(3)).toContainText('Delivery · Wichita Falls, TX');
  await expect(stops.nth(3)).toContainText('3 h 10 min');
  const det = page.getByRole('article', { name: 'Delivery Wichita Falls, TX' });
  await expect(det).toContainText(/Detention 1 h 1\d min|Detention 1 h 0\d min/);
  await expect(det.locator('.tr-pre')).toContainText(/Arrived: Dec 9, 2026, (12:59|1:00) PM/);
  await expect(page.getByRole('article', { name: 'Pickup Amarillo, TX' })).toContainText('within free time');
  expect(await infoText(page)).toContain('free time is 2 hours');
  await bigEnough(page.locator(`${WEEKS} button:visible`));
  await noMarkersShowThrough(page);
  await uncovered(page, page.locator('.ns-layer:not([inert]) .ns-layer-bar > *'));
  await page.screenshot({ path: `tests/e2e/shots/${shot}-stops.png` });
  await back(page);

  // Weather: from the model, labelled estimated, credited
  await openRow(page, 'Weather');
  const weather = top(page).getByRole('region', { name: 'Weather' });
  await expect(weather).toContainText('Wind at the truck');
  await expect(weather.locator('.tr-tile').filter({ hasText: 'Wind at the truck' })).toContainText(/13 mph/); // 8 m/s × 0.74 = 5.9 m/s ≈ 13 mph
  await expect(weather.locator('.tr-tile').filter({ has: page.locator('.tr-tile-label', { hasText: /^Temperature$/ }) })).toContainText('5°C');
  await expect(weather.locator('.tr-tile').filter({ hasText: 'Air density' })).toContainText(/1\.\d{3} kg\/m³/);
  await expect(weather.locator('.tr-tile').filter({ hasText: 'Wet road' })).toContainText(/min/);
  for (const t of await weather.locator('.tr-tile').all()) await expect(t.locator('.tr-tag')).toHaveText('Estimated');
  await expect(weather.getByRole('link', { name: 'Open-Meteo.com' })).toBeVisible();
  await page.screenshot({ path: `tests/e2e/shots/${shot}-weather.png` });
  await back(page);

  // Fill-up intervals: the measured one is usable, the date-only one is shown but not used
  await openRow(page, 'Fill-up intervals');
  const intervals = top(page).getByRole('region', { name: 'Fill-up intervals' });
  await expect(intervals.getByText('✓ Usable for calibration')).toHaveCount(1);
  await expect(intervals).toContainText('Not used');
  await expect(intervals).toContainText('date only');
  await expect(intervals.locator('tbody tr')).toHaveCount(2);
  await expect(intervals.locator('tr.tr-ok')).toContainText(/6\.9\d|7\.0\d/);
  // every interval fits its column (a card on a phone): nothing sticks out to the right, the measured MPG is on screen
  const col = (await intervals.boundingBox())!;
  for (const r of await intervals.locator('tbody tr').all()) { const b = (await r.boundingBox())!; expect(b.x + b.width).toBeLessThanOrEqual(col.x + col.width + 1); }
  await expect(intervals.locator('tr.tr-ok .tr-iv-mpg b')).toBeInViewport();
  expect(await infoText(page)).toContain('trip miles are the dash trip counter');
  await page.screenshot({ path: `tests/e2e/shots/${shot}-intervals.png` });
  await back(page);

  // Driving: the figures with where each comes from, and the time in each driving mode (text only: no colour key since G7)
  await openRow(page, 'Driving');
  const figures = top(page).getByRole('region', { name: 'Trip figures' });
  await expect(figures).toContainText('Miles driven');
  await expect(figures.locator('.tr-tile').filter({ hasText: 'Cruise speed' })).toContainText('on the dash (estimated');
  await expect(figures.locator('.tr-tile').filter({ hasText: 'Idle time' }).locator('.tr-tile-value')).toContainText(/min/);
  await expect(figures.locator('.tr-tile').filter({ hasText: 'Harsh events' }).locator('.tr-tile-value')).toContainText(/^3 /);
  expect(await figures.locator('.tr-tile').count()).toBe(6);
  for (const t of await figures.locator('.tr-tile').all()) await expect(t.locator('.tr-tag')).toHaveText(/Measured|Estimated/);
  const modes = top(page).getByRole('list', { name: 'Time in each driving mode' });
  await expect(modes).toContainText('Cruise');
  await expect(modes.locator('.tr-sw')).toHaveCount(0);
  await expect(top(page)).not.toContainText('Stop (numbered)');
  await page.screenshot({ path: `tests/e2e/shots/${shot}-driving.png` });
  await back(page);

  // Where the fuel went: a list of the picked days and the interval; each opens its causes
  await openRow(page, 'Where the fuel went');
  const fw = top(page).getByRole('region', { name: 'Where the fuel went' });
  await expect(fw.getByRole('button', { name: /^The selected days/ })).toBeVisible();
  await page.screenshot({ path: `tests/e2e/shots/${shot}-fuelwent-list.png` });
  await openRow(page, 'The selected days');
  const selectedCard = page.getByRole('article', { name: /The selected days/ });
  await expect(selectedCard).toContainText('Modelled total');
  await back(page);
  await openRow(page, 'Between two fill-ups');
  const card = page.getByRole('article', { name: /Between two fill-ups/ });
  await expect(card).toContainText('Burned');
  await expect(card).toContainText('Gap');
  for (const name of ['Baseline', 'Terrain', 'Wind and weather', 'Idle', 'Speed over 72 mph', 'Stop-and-go']) await expect(card.getByRole('rowheader', { name: new RegExp(name) })).toBeVisible();
  await expect(card.getByRole('rowheader', { name: /Modelled total/ })).toContainText('Estimated');
  // G6: the causes as bars around zero, the same figures as the table (the table is the text view)
  const bars = card.getByRole('list', { name: 'What cost or saved fuel' }).getByRole('listitem');
  await expect(bars).toHaveCount(5);
  const terrainCell = (await card.locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: /^Terrain/ }) }).locator('td').first().innerText()).trim();
  await expect(bars.first()).toContainText(`${terrainCell} gal`);
  await expect(bars.first()).toHaveAttribute('aria-label', /^Terrain: (extra|saved|no change)/);
  const gal = async (r: Locator): Promise<number> => Number((await r.locator('td').first().innerText()).replace(/[+,]/g, '').replace('−', '-'));
  let sum = 0;
  for (const name of ['Baseline', 'Terrain', 'Wind and weather', 'Idle', 'Speed over 72 mph', 'Stop-and-go']) sum += await gal(card.locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: new RegExp(name) }) }));
  expect(Math.abs(sum - (await gal(card.locator('tfoot tr'))))).toBeLessThan(0.051);
  const info = await infoText(page);
  expect(info).toContain('from your fill-up log');
  expect(info).toContain('Model vs measured');
  expect(info).toContain('/gal');
  expect(info).toContain('Baseline');
  await bigEnough(page.locator(`${WEEKS} button:visible`));
  await page.screenshot({ path: `tests/e2e/shots/${shot}-fuelwent.png` });
  await back(page);
  await back(page);
}

/** Trip Part 9: calibration. Synthetic only: the one real-looking interval is the story day's; 14 more are made from it (±8 % fuel). */
/** Settings → Fuel model → Model calibration. */
async function openCalibration(page: Page): Promise<void> {
  await openSettings(page);
  await openRow(page, 'Fuel model');
}
async function calibrationFlow(page: Page, shot: string): Promise<void> {
  await boot(page);
  await openTrips(page, false);
  await openDay(page);
  await expect(page.getByRole('button', { name: /^Where the fuel went/ })).toBeVisible();
  await openCalibration(page);
  const cal = page.locator('.ns-page[data-page="settings"]').getByRole('region', { name: 'Calibration' });
  await expect(cal).toContainText('1 of 3 good intervals so far');
  await expect(cal).toContainText('2 more needed; until then the model keeps using its priors');
  const sw = cal.getByRole('switch', { name: 'Use the calibrated truck profile' });
  await expect(sw).toBeDisabled();
  await expect(cal.getByRole('table')).toBeVisible(); // a preview of what one interval says
  await expect(cal).toContainText('a preview, not applied');
  await page.screenshot({ path: `tests/e2e/shots/${shot}-calib-1of15.png` });
  await back(page);
  await goFuel(page);
  await openDay(page);
  await openInterval(page);
  const priors = await infoText(page);
  expect(priors).toContain('Honest accuracy');
  expect(priors).toContain('(priors)');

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
  await openCalibration(page);
  await expect(cal).toContainText('15 good intervals so far');
  await expect(cal).toContainText('enough to calibrate');
  await expect(sw).toBeEnabled();
  // this truck burns about 10 % more than the priors say, and the fit predicts that: it switches itself on (2026-12-16)
  await expect(sw).toBeChecked();
  await expect(cal).toContainText('On by itself, because the fitted values predict your fill-ups better than the priors');
  // the owner's switch wins, and stays as set
  await sw.uncheck();
  await expect(cal).toContainText('Off: the fuel model above runs with the priors');
  await page.reload();
  await openCalibration(page);
  await expect(sw).not.toBeChecked();
  for (const name of ['Air drag', 'Rolling resistance', 'Climbing', 'Speeding up', 'Idling', 'Engine base load']) await expect(cal.getByRole('rowheader', { name: new RegExp(name) })).toBeVisible();
  await expect(cal.getByRole('table')).toContainText('gal/h');
  await expect(cal).toContainText(/Model vs measured over 15 intervals: priors off by \d+\.\d %/);
  await expect(cal).toContainText('honest accuracy after calibration');

  // the owner's switch: on → the model runs calibrated; it survives another reload
  await sw.check();
  await expect(cal).toContainText('On: the fuel model above runs with the fitted values');
  await back(page);
  await goFuel(page);
  await openDay(page);
  await openInterval(page);
  const fitted = await infoText(page);
  expect(fitted).toContain('(calibrated)');
  expect(fitted).toMatch(/Honest accuracy [+−]?\d+ %/);
  await back(page);
  await back(page);
  await page.reload();
  await openCalibration(page);
  await expect(sw).toBeChecked();

  const targets = cal.locator('button:visible, .tr-calib-label');
  for (const t of await targets.all()) expect((await t.boundingBox())!.height, await t.innerText()).toBeGreaterThanOrEqual(43.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `tests/e2e/shots/${shot}-calib-on.png` });
  await axe(page, '.ns-page[data-page="settings"]');
  await darkTheme(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await axe(page, '.ns-page[data-page="settings"]');
  await page.screenshot({ path: `tests/e2e/shots/${shot}-calib-on-dark.png` });

  // forget: a confirm page, then it is back to the priors and the count starts over
  await cal.getByRole('button', { name: 'Forget saved calibration' }).click();
  await page.getByRole('dialog', { name: 'Forget the saved calibration?' }).getByRole('button', { name: 'Forget' }).click();
  await expect(page.getByText('The saved calibration was forgotten.')).toBeVisible();
  await expect(cal).toContainText(/[01] of 3 good intervals so far/);
  await expect(sw).toBeDisabled();
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

  test('the story day: Day screen and the screens behind it; Copy; axe clean in light and dark', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const asked = await boot(page);
    await openTrips(page, false);
    await expect(page.locator('.fp-recorded')).toBeHidden();
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-days.png' });
    await checkTrip(page, 'trips-phone');
    // pickup and delivery, the street address found at once (no ZIP fallback); the Loads page's own fuel job asks the same two
    expect(new Set(asked).size).toBe(2);
    expect(asked.length).toBeLessThanOrEqual(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await openRow(page, 'Stops');
    const det = page.getByRole('article', { name: 'Delivery Wichita Falls, TX' });
    await det.getByRole('button', { name: /Copy the delivery detention text/ }).click();
    await expect(page.getByText('Copied.')).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain('Delivery — load 4471, Wichita Falls, TX');
    expect(text).toContain('Detention: 1 h');
    await back(page);

    await axe(page);
    await darkTheme(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await axe(page);
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-dark-day.png' });
    await openRow(page, 'Fill-up intervals');
    await axe(page);
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-dark-intervals.png' });
    await back(page);
    await openInterval(page);
    await axe(page);
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-dark-fuelwent.png' });
  });

  test('calibration: 1 of 3, then 15 with the switch, kept over reloads', async ({ page }) => { await calibrationFlow(page, 'trips-phone'); });

  test('Show track on map draws the day and switches to the map', async ({ page }) => {
    await boot(page);
    await openTrips(page, false);
    await openDay(page);
    await page.getByRole('button', { name: 'Show track on map' }).click();
    await expect(page.locator(WEEKS)).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__map?.getSource('trip-track') !== undefined && window.__map?.getLayer('trip-track') !== undefined)).toBe(true);
  });

  test('the fill-up intervals fit a phone from 360 to 412 px wide (D3)', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await boot(page);
    await openTrips(page, false);
    await openDay(page);
    await openRow(page, 'Fill-up intervals');
    const intervals = top(page).getByRole('region', { name: 'Fill-up intervals' });
    for (const width of [360, 390, 412]) {
      await page.setViewportSize({ width, height: 800 });
      // measured against the card itself (the pushed screen may still be sliding in); the card must fit the window too
      const over = await intervals.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const out = [...el.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > box.right + 1).map((n) => `${n.tagName}.${n.className}`);
        return box.width > document.documentElement.clientWidth ? ['the card', ...out] : out;
      });
      expect(over, `something sticks out at ${width} px`).toEqual([]);
      await expect(intervals.locator('tr.tr-ok .tr-iv-mpg b')).toBeInViewport();
    }
  });

  test('with one recorded day there is no compare row', async ({ page }) => {
    await boot(page);
    await openTrips(page, false);
    await expect(page.locator('.fp-days-master').getByRole('button', { name: /^Compare several days/ })).toHaveCount(0); // one day only
  });

  test('the geocoder is down: a toast, the loads are not matched, and the screens stay usable', async ({ page }) => {
    await boot(page, { geocoder: 'down' });
    // toasts last 4 s and a loaded machine can be slow to get here: record every toast as it appears
    await page.addInitScript(() => {
      const seen: string[] = ((window as unknown as { __toasts: string[] }).__toasts = []);
      new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach((n) => { if (n instanceof HTMLElement && n.classList.contains('toast')) seen.push(n.textContent ?? ''); }); })
        .observe(document, { childList: true, subtree: true });
    });
    await openTrips(page, false);
    await openDay(page);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts.join('|')), { timeout: 30_000 }).toContain('could not be looked up'); // up to 3 failing queries per stop, so it can take a while
    await expect(top(page).getByRole('region', { name: 'Things to check' })).toContainText('no stop found');
    await openRow(page, 'Stops');
    await expect(page.getByRole('list', { name: 'Stops' }).getByRole('listitem')).toHaveCount(4);
    await expect(top(page).getByRole('region', { name: 'Detention' })).toContainText('No pickup or delivery of a saved load was found');
    await back(page);
    await openRow(page, 'Fill-up intervals');
    await expect(top(page).getByRole('region', { name: 'Fill-up intervals' }).locator('tbody tr')).toHaveCount(2);
  });

  test('the weather is down: a toast, a screen with Try again, and the rest of the day is unaffected', async ({ page }) => {
    await boot(page, { weather: 'down' });
    await openTrips(page, false);
    await openDay(page);
    await expect(page.getByRole('alert').filter({ hasText: 'weather could not be loaded' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Weather/ })).toContainText('Tap to try again');
    await expect(page.getByRole('region', { name: 'Timeline' }).getByRole('img', { name: /Weather under the bar/ })).toHaveCount(0);
    await openRow(page, 'Weather');
    const card = top(page).getByRole('region', { name: 'Weather' });
    await expect(card).toContainText('The weather could not be loaded');
    await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible();
    await bigEnough(card.getByRole('button'));
    await axe(page);
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-weather-down.png' });
    await back(page);
    await openRow(page, 'Stops');
    await expect(page.getByRole('list', { name: 'Stops' }).getByRole('listitem')).toHaveCount(4);
    await back(page);
    await openRow(page, 'Where the fuel went');
    await expect(top(page).getByRole('region', { name: 'Where the fuel went' }).getByRole('button', { name: /^The selected days/ })).toBeVisible();
  });

  test('the phone logged the weather all day (app 0.3.0): its readings are used and Open-Meteo history is not asked', async ({ page }) => {
    await boot(page);
    // trip-2026-12-09-weather.csv: a reading every 15 min along the story track, 4 m/s from the north, -2 °C (synthetic)
    await openTrips(page, false, [`${FX}trip-story-2026-12-09.zip`, `${FX}trip-2026-12-09-weather.csv`]);
    await openDay(page);
    await expect(page.getByRole('region', { name: 'Timeline' }).getByRole('img', { name: /Weather under the bar\./ })).toHaveAttribute('aria-label', /from the N, −2°C/);
    await openRow(page, 'Weather');
    const weather = top(page).getByRole('region', { name: 'Weather' });
    await expect(weather.locator('.tr-tile').filter({ has: page.locator('.tr-tile-label', { hasText: /^Temperature$/ }) })).toContainText('−2°C');
    await expect(weather).toContainText('logged by the phone every 15 min');
    await expect(weather.locator('.tr-tile').filter({ hasText: 'Wind at the truck' })).toContainText(/6\.\d mph|7 mph/); // 4 m/s × 0.74 ≈ 6.6 mph
    await expect(weather.getByRole('link', { name: 'Open-Meteo.com' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __weatherCalls(): Promise<number> }).__weatherCalls())).toBe(0);
    await page.screenshot({ path: 'tests/e2e/shots/trips-phone-weather-live.png' });
  });

  test('with no recorded days it says so and offers Import files', async ({ page }) => {
    await boot(page);
    await page.goto('/?debug&tab=weeks');
    const screen = await tripsView(page, 'Days');
    const empty = page.locator('.fp-days-view');
    await expect(empty.getByRole('button', { name: 'Import files' })).toBeVisible();
    await expect(empty.getByRole('button', { name: 'Check the bot' })).toBeVisible(); // these specs are logged in
    await screen.locator('input[type=file]').setInputFiles(`${FX}trip-story-2026-12-09.zip`);
    await expect(empty.getByRole('button', { name: /^Wed, Dec 9/ })).toBeVisible(); // the list fills in once imported
  });
});

/** The number of columns a grid element lays out (its computed track list). */
const gridColumns = (loc: Locator): Promise<number> =>
  loc.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter((t) => t.endsWith('px')).length);

/** Part 6: the split fills the height under the screen's bar: the list and the pane reach the bottom and scroll on their own. */
async function fillsViewport(page: Page, view: Locator): Promise<void> {
  const vh = page.viewportSize()!.height;
  for (const part of ['.ns-split-master', '.ns-split-detail']) {
    const b = (await view.locator(part).boundingBox())!;
    // down to the room of the floating pages pill (nav.css: 62 px + 2 × 12 px)
    expect(b.y + b.height, `${part} reaches the bottom`).toBeGreaterThan(vh - 60 - 86);
    expect(b.y + b.height, `${part} stays on screen`).toBeLessThanOrEqual(vh + 1);
  }
  // the list scrolls on its own (the import and the recorded list follow under the split, Weeks → Data, Part 12)
  expect(await view.locator('.ns-split-master').evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
}

test.describe('desktop 1440', () => {
  test.skip(({ isMobile }) => isMobile, 'wide checks run once, in the desktop project');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Part 6: the day pane is three columns (tiles · chart · lists) and the split fills the screen', async ({ page }) => {
    await boot(page);
    await openTrips(page, true);
    const view = page.locator('.fp-days-view.is-split');
    await expect(view.getByRole('group', { name: 'The day in figures' })).toBeVisible();
    const live = view.locator('.fp-day-live');
    expect(await gridColumns(live)).toBeGreaterThanOrEqual(3);
    // the day pane is drawn again when its lists and weather arrive: measure all three in one snapshot, until it settles
    const layout = () => live.evaluate((el) => {
      const r = (x: Element | null | undefined) => (x ? x.getBoundingClientRect() : null);
      const stops = [...el.querySelectorAll('button')].find((b) => /^\s*Stops/.test(b.textContent ?? ''));
      const [tiles, chart, more] = [r(el.querySelector('.ns-tiles')), r(el.querySelector('.fp-timeline')), r(stops)];
      if (!tiles || !chart || !more) return 'not yet';
      const ok = tiles.right <= chart.left + 1 && chart.right <= more.left + 1 && Math.abs(tiles.top - chart.top) < 4 && more.top < 900 * 0.75;
      return ok ? 'ok' : JSON.stringify({ tiles, chart, more });
    });
    // tiles | chart | lists side by side, all near the top of the pane (the lists above the fold)
    await expect.poll(layout, { timeout: 10_000 }).toBe('ok');
    await fillsViewport(page, view);
    // ~70 characters: no paragraph in the pane runs wider than the measure
    const tooWide = await view.locator('.ns-split-detail p').evaluateAll((ps) => ps.filter((p) => {
      const ch = parseFloat(getComputedStyle(p).fontSize) * 0.62; // a wide estimate of one character
      return p.getBoundingClientRect().width > ch * 72;
    }).length);
    expect(tooWide).toBe(0);
    await page.screenshot({ path: 'tests/e2e/shots/trips-1440-day.png' });
    await axe(page);
  });
});

test.describe('iPad', () => {
  test.skip(({ isMobile }) => isMobile, 'iPad checks run once, in the desktop project with an iPad viewport');
  test.use({ viewport: { width: 1194, height: 834 }, deviceScaleFactor: 2 });

  test('calibration: 1 of 3, then 15 with the switch, kept over reloads', async ({ page }) => { await calibrationFlow(page, 'trips-ipad'); });

  test('two panes: the days on the left, the day and the screens behind it on the right; axe clean in light and dark', async ({ page }) => {
    await boot(page);
    await openTrips(page, true);
    const view = page.locator('.fp-days-view.is-split');
    await expect(view).toBeVisible();
    await expect(view.locator('.ns-split-master')).toContainText('Wed, Dec 9');
    await expect(view.locator('.ns-split-detail').getByRole('group', { name: 'The day in figures' })).toBeVisible(); // no empty half
    // Part 6: the pane is wide enough for its two-column layout; the four tiles sit in one row across it
    const tileTops = await view.locator('.ns-split-detail .ns-tiles .ns-tile').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(tileTops).toHaveLength(4);
    expect(new Set(tileTops).size).toBe(1);
    expect(await gridColumns(view.locator('.fp-day-live'))).toBe(2);
    await fillsViewport(page, view);
    await page.screenshot({ path: 'tests/e2e/shots/trips-ipad-days.png' });
    await checkTrip(page, 'trips-ipad');
    // a pushed screen opens inside the pane and never covers the list
    await openRow(page, 'Stops');
    await expect(view.locator('.ns-split-master')).toBeVisible();
    await expect(view.locator('.ns-split-detail').getByRole('list', { name: 'Stops' })).toBeVisible();
    await back(page);
    await axe(page);
    await darkTheme(page);
    await axe(page);
    await page.screenshot({ path: 'tests/e2e/shots/trips-ipad-dark-day.png' });
  });
});

test('an imported day builds a scoped history entry without inventing a departure forecast', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await boot(page,{withHistory:true});
  await openTrips(page,false);
  await openSettings(page);
  await openAdvanced(page);
  const history=page.locator('.history-settings');
  await expect(history).toContainText(/1 closed trip/, {timeout:15000});
  await expect(history).toContainText('No eligible intervals yet');
  await history.getByRole('button',{name:/Rebuild history/}).click();
  await page.getByRole('dialog',{name:'Rebuild the driving history?'}).getByRole('button',{name:'Rebuild'}).click();
  await page.reload();
  await openSettings(page);
  await openAdvanced(page);
  await expect(history).toContainText(/1 closed trip/, {timeout:15000});
  const count=await page.evaluate(async () => {
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const req=indexedDB.open('ep-departure-forecasts');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    try {
      return await new Promise<number>((resolve,reject)=>{
        const req=db.transaction('originals').objectStore('originals').count();
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
    } finally { db.close(); }
  });
  expect(count).toBe(0);
});
