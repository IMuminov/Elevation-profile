// Walk every page of the built app with a synthetic dataset and save screenshots.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
const ROOT = new URL('../../../', import.meta.url).pathname;
const require = createRequire(ROOT);
const { chromium } = require('playwright');

// usage: PW_EXE=/opt/pw-browsers/chromium node walkthrough.mjs <out-dir>|after|weeks phone|ipad|desktop light|dark [scheme]
// (serve dist on :4173 first). `after` writes into the committed evidence folder
// docs/review/design-review/after/<viewport>-<theme>[-<scheme>]/ instead of a scratch directory; `weeks` walks only the
// Weeks page (docs/WEEKS_TRIPS_PLAN.md Part 6) into docs/review/weeks/<viewport>-<theme>/.
const MODE = process.argv[3] ?? 'phone'; // phone | ipad | desktop
const THEME = process.argv[4] ?? 'light';
const SCHEME = process.argv[5] ?? 'instrument'; // instrument | paper | roadsign | carnival | ink
const COMMITTED = `${ROOT}docs/review/design-review/after/${MODE}-${THEME}${SCHEME === 'instrument' ? '' : `-${SCHEME}`}`;
const WEEKS_ONLY = process.argv[2] === 'weeks';
const OUT = process.argv[2] === 'after' ? COMMITTED : WEEKS_ONLY ? `${ROOT}docs/review/weeks/${MODE}-${THEME}` : process.argv[2];
if (!OUT) { console.error('usage: node walkthrough.mjs <out-dir>|after|weeks phone|ipad|desktop light|dark [scheme]'); process.exit(2); }
mkdirSync(OUT, { recursive: true });
/** Progress lines go to stdout (a CLI script, so not console.log, which the lint rule keeps out of the app). */
const log = (...parts) => process.stdout.write(`${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`);
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const story = JSON.parse(readFileSync(`${ROOT}tests/fixtures/trip/story.json`, 'utf8'));
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
const fixture = (n) => readFileSync(`${ROOT}tests/fixtures/${n}`, 'utf8');

const base = { broker: 'Synthetic Freight', weight: '38,000 lbs', equipment: 'Dry van', commodity: 'Boxes', addedAt: '2026-11-10T15:00:00Z' };
const stop = (when, address, zip) => ({ when, address, zip });
const P = {
  DEN: ['4300 BRIGHTON BLVD DENVER, CO 80216', '80216'], AMA: ['100 N MAIN ST AMARILLO, TX 79101', '79101'],
  DAL: ['10 MAIN ST DALLAS, TX 75201', '75201'], ATL: ['500 PEACHTREE ST ATLANTA, GA 30303', '30303'],
  JC: ['80 COUNTY RD JERSEY CITY, NJ 07097', '07097'], OC: ['2201 E COLLEGE AVE OAK CREEK, WI 53154', '53154'],
  IND: ['900 W WASHINGTON ST INDIANAPOLIS, IN 46204', '46204'], KC: ['1200 MAIN ST KANSAS CITY, MO 64105', '64105'],
  CHI: ['3300 S ASHLAND AVE CHICAGO, IL 60608', '60608'], MEM: ['50 S FRONT ST MEMPHIS, TN 38103', '38103'],
};
const L = (id, rate, a, wa, b, wb, mi, dh = 0) => ({ ...base, id, loadNo: id, rate, pickup: stop(wa, ...P[a]), delivery: stop(wb, ...P[b]), miles: { deadhead: dh, loaded: mi, total: mi + dh } });
const loads = [
  L('T1101', 2100, 'JC', '11-16-2026 08:00', 'IND', '11-17-2026 10:00', 710), L('T1102', 1650, 'IND', '11-18-2026 07:00', 'KC', '11-19-2026 09:00', 482, 35),
  L('T1103', 2300, 'KC', '11-20-2026 09:00', 'DEN', '11-21-2026 12:00', 604),
  L('T1201', 1900, 'DEN', '11-23-2026 08:00', 'DAL', '11-24-2026 16:00', 795), L('T1202', 2500, 'DAL', '11-25-2026 08:00', 'ATL', '11-26-2026 15:00', 780),
  L('T1203', 1400, 'ATL', '11-27-2026 10:00', 'MEM', '11-28-2026 09:00', 383, 20),
  L('T1301', 2800, 'MEM', '11-30-2026 08:00', 'CHI', '12-01-2026 12:00', 533), L('T1302', 3100, 'CHI', '12-02-2026 08:00', 'JC', '12-03-2026 17:00', 790),
  L('T1303', 2400, 'JC', '12-04-2026 08:00', 'OC', '12-06-2026 10:00', 870),
  L('T1401', 1900, 'DEN', '12-07-2026 07:00', 'AMA', '12-08-2026 09:00', 435, 60),
  story.load,
  L('T1403', 2600, 'DAL', '12-11-2026 08:00', 'ATL', '12-12-2026 18:00', 780, 140),
  { ...L('T1404', null, 'ATL', '12-13-2026 09:00', 'MEM', '12-14-2026 09:00', 383), rate: null },
];
const F = (id, when, gal, ppg, label, lat, lng, odo) => ({ id, gallons: gal, pricePerGal: ppg, totalUsd: Math.round(gal * ppg * 100) / 100, retailPerGal: ppg + 0.42, receiptNo: null, odometer: odo, when, whenIsNow: false, location: { lat, lng, label }, addedAt: `${when.slice(0, 10)}T20:00:00.000Z` });
const fuelups = [
  F('a1', '2026-11-16T15:10', 128.4, 3.52, 'Pilot, Carlisle PA', 40.2, -77.2, 505100), F('a2', '2026-11-18T09:20', 104.2, 3.38, "Love's, Effingham IL", 39.1, -88.5, 505910),
  F('a3', '2026-11-20T18:40', 131.0, 3.29, 'Flying J, Limon CO', 39.26, -103.69, 506830), F('a4', '2026-11-24T08:15', 119.7, 3.31, "Love's, Amarillo TX", 35.19, -101.8, 507760),
  F('a5', '2026-11-26T07:50', 126.3, 3.44, 'Pilot, Meridian MS', 32.36, -88.7, 508590), F('a6', '2026-12-01T06:30', 98.6, 3.47, 'TA, Effingham IL', 39.1, -88.5, 509590),
  F('a7', '2026-12-03T12:05', 139.5, 3.58, 'Pilot, Hubbard OH', 41.15, -80.57, 510470), F('a8', '2026-12-05T16:45', 141.2, 3.41, "Love's, Portage IN", 41.57, -87.17, 511300),
  ...story.fillups,
];
const measured = {};
for (const [id, gal, usd] of [['T1101', 108, 380], ['T1102', 79, 267], ['T1103', 96, 316], ['T1201', 118, 391], ['T1202', 117, 402], ['T1203', 60, 206], ['T1301', 81, 281], ['T1302', 124, 444], ['T1303', 133, 454], ['T1401', 74, 252]]) {
  const l = loads.find((x) => x.id === id);
  measured[id] = { fuelGal: gal, fuelUsd: usd, defUsd: Math.round(gal * 0.03 * 3.5 * 100) / 100, loadedMiles: l.miles.loaded };
}
const settlement = {
  id: 'ST-0001', statementDate: '2026-12-08', periodStart: '2026-11-30', periodEnd: '2026-12-06', checkDate: '2026-12-10', tariffPercent: 88,
  earningsUsd: 7304, deductionsUsd: 2986.4, netPayUsd: 4317.6,
  loads: [
    { loadNo: 'T1301', from: 'Memphis, TN', to: 'Chicago, IL', pickupDate: '2026-11-30', grossUsd: 2800, emptyMiles: 0, paidUsd: 2464 },
    { loadNo: 'T1302', from: 'Chicago, IL', to: 'Jersey City, NJ', pickupDate: '2026-12-02', grossUsd: 3100, emptyMiles: 0, paidUsd: 2728 },
    { loadNo: 'T1303', from: 'Jersey City, NJ', to: 'Oak Creek, WI', pickupDate: '2026-12-04', grossUsd: 2400, emptyMiles: 0, paidUsd: 2112 },
  ],
  deductions: [
    { type: 'Insurance', description: 'Insurance', kind: 'insurance', usd: 350 }, { type: 'Ifta', description: 'IFTA', kind: 'ifta', usd: 30 },
    { type: 'Eld Logbook', description: 'ELD Logbook', kind: 'eld', usd: 30 }, { type: 'Other', description: 'Fuel card fee', kind: 'fee', usd: 30 },
    { type: 'Truck Rental', description: 'Leasing', kind: 'rental', usd: 1001 }, { type: 'Truck Mileage', description: 'Truck mileage', kind: 'mileage', usd: 197.4, ratePerMi: 0.09 },
    { type: 'Fuel', description: 'Fuel', kind: 'fuel', usd: 1299.1 }, { type: 'Toll', description: 'Toll', kind: 'toll', usd: 48.9 },
  ],
  fuel: [
    { date: '2026-12-01', city: 'Effingham', state: 'IL', gallons: 98.6, retailUsd: 383.6, invoiceUsd: 342.1 },
    { date: '2026-12-03', city: 'Hubbard', state: 'OH', gallons: 139.5, retailUsd: 558, invoiceUsd: 487.2 },
    { date: '2026-12-05', city: 'Portage', state: 'IN', gallons: 141.2, retailUsd: 540.8, invoiceUsd: 469.8 },
  ],
  tolls: [{ date: '2026-12-02', plaza: 'Indiana Toll Road - 21', usd: 40.45, loadNo: 'T1302' }, { date: '2026-12-06', plaza: 'Illinois Tollway - 41', usd: 8.45, loadNo: 'T1303' }],
};
const costs = { fixedWeekly: { truckPayment: 0, insurance: 0, permits: 40, iftaFee: 0, other: 0 }, maintPerMile: 0.08, defPerGal: 3.5, tolls: { T1201: 18.5, T1202: 12 }, customWeekly: [{ id: 'c1', name: 'Phone and ELD', usdPerWeek: 45 }], oneOffs: [{ id: 'o1', date: '2026-11-25', name: 'Tire repair', usd: 285 }, { id: 'o2', date: '2026-12-08', name: 'Scale ticket', usd: 14.5 }] };

function openMeteoBody(url) {
  const q = new URL(url).searchParams;
  const lats = (q.get('latitude') ?? '').split(','), lngs = (q.get('longitude') ?? '').split(',');
  const t0 = Date.parse(`${q.get('start_date')}T00:00:00Z`), t1 = Date.parse(`${q.get('end_date')}T23:00:00Z`);
  const times = [];
  for (let t = t0; t <= t1; t += 3_600_000) times.push(new Date(t).toISOString().slice(0, 16));
  const col = (f) => times.map(f);
  return lats.map((lat, i) => ({ latitude: Number(lat), longitude: Number(lngs[i]), hourly: { time: times, wind_speed_10m: col(() => 8), wind_direction_10m: col(() => 270), wind_gusts_10m: col(() => 12), temperature_2m: col(() => 5), precipitation: col((t) => (/T1[67]:00$/.test(t) ? 1.5 : 0)), surface_pressure: col(() => 900) } }));
}

const vp = MODE === 'phone' ? { width: 390, height: 844 } : MODE === 'ipad' ? { width: 1194, height: 834 } : { width: 1440, height: 900 };
const browser = await chromium.launch({ executablePath: process.env.PW_EXE, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: MODE === 'phone' ? 2 : 1, hasTouch: MODE !== 'desktop', isMobile: MODE === 'phone', timezoneId: 'America/Chicago', serviceWorkers: 'block', geolocation: { latitude: 32.78, longitude: -96.8 }, permissions: ['geolocation'], colorScheme: THEME });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.clock.install({ time: new Date('2026-12-11T15:00:00Z') });
await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
await page.route('**/tiles.openfreemap.org/styles/**', (r) => r.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe6dc' } }] } }));
await page.route('**/elevation-tiles-prod/terrarium/**', (r) => r.fulfill({ path: `${ROOT}tests/fixtures/tiles/terrarium-ramp.png`, contentType: 'image/png', headers: cors }));
await page.route('**/photon.komoot.io/**', (r) => r.fulfill({ body: fixture(/reverse/.test(r.request().url()) ? 'photon-reverse.json' : /milw/i.test(r.request().url()) ? 'photon-milwaukee.json' : 'photon-newark.json'), contentType: 'application/json', headers: cors }));
await page.route('**/valhalla1.openstreetmap.de/**', (r) => r.fulfill({ body: fixture('valhalla-trip.json'), contentType: 'application/json', headers: cors }));
await page.route('**open-meteo.com/**', (r) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(openMeteoBody(r.request().url())) }));
await page.route('**/mesonet.agron.iastate.edu/**', (r) => r.fulfill({ status: 400, headers: cors, body: 'down' }));
await page.route('**/nominatim.openstreetmap.org/**', (r) => r.fulfill({ status: 500, body: 'down', headers: cors }));
await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
await page.route(`${API}/**`, (r) => {
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
  const body = new URL(r.request().url()).pathname.includes('/trip/') ? { tz: 'America/Chicago', days: [] } : { loads, fuelups, settlements: [settlement] };
  return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
});
await page.addInitScript(({ measured, costs, theme, scheme }) => {
  if (sessionStorage.getItem('ep:seeded')) return;
  sessionStorage.setItem('ep:seeded', '1');
  localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
  localStorage.setItem('ep:safety-ack', '1');
  localStorage.setItem('ep:money-measured', JSON.stringify(measured));
  localStorage.setItem('ep:trip-costs', JSON.stringify(costs));
  localStorage.setItem('ep:theme', theme);
  localStorage.setItem('ep:scheme', scheme);
}, { measured, costs, theme: THEME, scheme: SCHEME });

let n = 0;
const shot = async (name, opts = {}) => {
  await page.waitForTimeout(opts.wait ?? 700);
  const f = `${OUT}/${String(++n).padStart(2, '0')}-${MODE}-${name}.png`;
  await page.screenshot({ path: f, fullPage: false });
  log('shot', f);
};
const step = async (name, fn) => { try { await fn(); } catch (e) { console.error('FAIL', name, String(e).split('\n')[0]); } };
const go = (tab) => page.evaluate((t) => window.dispatchEvent(new CustomEvent('ep:go', { detail: t })), tab);
const scrollPage = (sel, y) => page.evaluate(({ sel, y }) => { const els = [...document.querySelectorAll(sel)]; for (const el of els) { let p = el; while (p) { if (p.scrollHeight > p.clientHeight + 4 && getComputedStyle(p).overflowY !== 'visible') { p.scrollTop = y; return p.className; } p = p.parentElement; } } window.scrollTo(0, y); return 'window'; }, { sel, y });

await page.goto('http://localhost:4173/?debug');
await page.waitForTimeout(2500);
if (THEME === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; window.dispatchEvent(new Event('ep:theme')); });

const WEEKS = '.ns-page[data-page="weeks"]';
const walkWeeks = async () => {
  const wk = page.locator(WEEKS);
  await step('weeks-week', async () => {
    await go('weeks'); await wk.locator('.wk-hero').first().waitFor({ state: 'visible' }); await shot('weeks-week', { wait: 1500 });
    await scrollPage(`${WEEKS} .wk-hero`, 700); await shot('weeks-week-scrolled');
    await scrollPage(`${WEEKS} .wk-hero`, 1500); await shot('weeks-week-scrolled2');
    await scrollPage(`${WEEKS} .wk-hero`, 0);
    await wk.getByRole('button', { name: 'Older week' }).click(); await shot('weeks-lastweek');
    await scrollPage(`${WEEKS} .wk-hero`, 1500); await shot('weeks-lastweek-scrolled');
  });
  await step('weeks-trip', async () => {
    await scrollPage(`${WEEKS} .wk-hero`, 0);
    await wk.locator('.wk-card').first().click(); await wk.locator('.wk-trip').last().waitFor({ state: 'visible' }); await shot('weeks-trip', { wait: 1000 });
    await scrollPage(`${WEEKS} .wk-trip-hero`, 700); await shot('weeks-trip-scrolled');
    await scrollPage(`${WEEKS} .wk-trip-hero`, 1600); await shot('weeks-trip-scrolled2');
    await page.goBack(); await page.waitForTimeout(600);
  });
  await step('weeks-trips', async () => { await wk.getByRole('tab', { name: 'Trips', exact: true }).click(); await shot('weeks-trips'); });
  await step('weeks-month', async () => { await wk.getByRole('tab', { name: 'Month', exact: true }).click(); await shot('weeks-month'); await scrollPage(`${WEEKS} .ns-seg`, 700); await shot('weeks-month-scrolled'); });
  await step('weeks-add-cost', async () => {
    await wk.getByRole('button', { name: 'Add a cost' }).click(); await shot('weeks-add-cost');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  });
  await step('weeks-data', async () => { await wk.getByRole('button', { name: 'Data', exact: true }).click(); await shot('weeks-data'); await page.goBack(); });
};
if (WEEKS_ONLY) {
  await walkWeeks();
  log('errors', errors.slice(0, 5));
  await browser.close();
  process.exit(0);
}
const MONEY = '.ns-page[data-page="money"]';
await step('today', async () => {
  await shot('today', { wait: 1500 });
  await scrollPage('.ns-page[data-page="today"] h1', 600); await shot('today-scrolled');
});
await step('money', async () => {
  await go('money'); await shot('money-week', { wait: 1500 });
  await scrollPage(`${MONEY} .ns-hero`, 600); await shot('money-week-scrolled');
  const fin = page.locator(MONEY);
  // a load opens in place; its Receipt button opens the gross-to-net sheet
  await fin.locator('.load-bar').first().click(); await shot('money-load-open');
  await fin.getByRole('button', { name: 'Receipt' }).first().click(); await shot('money-load-receipt');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await fin.locator('.load-bar').first().click();
  await scrollPage(`${MONEY} .ns-hero`, 0);
  if (MODE === 'phone') { await fin.getByRole('button', { name: 'Older week' }).click(); } else { await fin.locator('.ns-row-btn', { hasText: 'Last week' }).first().click(); }
  await shot('money-lastweek-settled');
  await scrollPage(`${MONEY} .ns-hero`, 700); await shot('money-lastweek-settlement');
  await scrollPage(`${MONEY} .ns-hero`, 1500); await shot('money-lastweek-settlement2');
  await scrollPage(`${MONEY} .ns-hero`, 0);
  await fin.getByRole('tab', { name: 'Month' }).click(); await shot('money-month');
  await scrollPage(`${MONEY} .ns-seg`, 600); await shot('money-month-scrolled');
  await fin.getByRole('tab', { name: 'Costs' }).click(); await shot('money-costs');
  await scrollPage(`${MONEY} .ns-seg`, 700); await shot('money-costs-scrolled');
});
await step('settings', async () => {
  await go('settings'); await page.locator('.ns-page[data-page="settings"]').waitFor({ state: 'visible' }); await shot('settings');
  await scrollPage('.ns-page[data-page="settings"] h1', 700); await shot('settings-scrolled');
});
await step('trips', async () => {
  await go('trips'); await page.locator('.fuel-page').waitFor({ state: 'visible' });
  const seg = page.locator('.fuel-page .ns-seg');
  await seg.getByRole('tab', { name: 'Recorded', exact: true }).click(); await shot('trips-recorded-empty');
  await page.locator('.fuel-page input[type=file]').setInputFiles([`${ROOT}tests/fixtures/trip/trip-story-2026-12-09.zip`]);
  await shot('trips-recorded', { wait: 4000 });
  await seg.getByRole('tab', { name: 'Fill-ups', exact: true }).click(); await shot('trips-fillups');
  await page.locator('.fuel-page').getByRole('button', { name: 'Older week' }).click().catch(() => {}); await shot('trips-fillups-lastweek');
  await seg.getByRole('tab', { name: 'Days', exact: true }).click(); await shot('trips-days', { wait: 2500 });
  if (await page.locator('.fp-days-view.is-split').count() === 0) await page.locator('.fp-days-master .ns-row-btn').first().click();
  await shot('trips-day', { wait: 5000 });
  for (const [name, re] of [['stops', /^Stops/], ['fuelwent', /^Where the fuel went/], ['weather', /^Weather/], ['intervals', /^Fill-up intervals/]]) {
    await step(name, async () => { await page.getByRole('button', { name: re }).first().click(); await shot(`trips-day-${name}`, { wait: 3000 }); await page.goBack(); await page.waitForTimeout(600); });
  }
});
await step('map', async () => {
  await go('map'); await page.waitForTimeout(1500); await shot('map-initial');
  await page.evaluate(() => {
    const s = window.__store; const wp = (id, lngLat, label) => ({ id, lngLat, label });
    const start = wp('a', [-74.1724, 40.7357], 'Newark, New Jersey'), end = wp('b', [-87.9065, 43.035], 'Milwaukee, Wisconsin');
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  });
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready', null, { timeout: 30000 });
  await shot('map-route', { wait: 2500 });
  // on a phone Elevation is the full-screen graph; its corner Map button comes back
  for (const m of ['elevation', 'tolls', 'live']) await step(`mode-${m}`, async () => {
    const b = page.locator(`.map-menu [data-mode="${m}"]`);
    await b.click(); await shot(`map-mode-${m}`, { wait: 2000 });
    if (m === 'elevation' && MODE === 'phone') await page.getByRole('button', { name: 'Back to the map' }).click();
  });
  await page.evaluate(() => window.__store.set({ mapMode: 'route' }));
  // Fuel now (was Fuel · Now): a screen pushed from Today
  await go('today'); await page.getByRole('button', { name: /^Fuel now/ }).click(); await shot('today-fuel-now', { wait: 6000 });
  await scrollPage('.fp-nowscreen .fp-trip', 650); await shot('today-fuel-now-scrolled');
  // live on with no GPS fix: "Right now" is one line (Design Part 2)
  await step('fuel-now-no-fix', async () => { await page.evaluate(() => window.__store.set({ liveMode: 'gps', position: null })); await scrollPage('.fp-nowscreen .fp-trip', 0); await shot('today-fuel-now-live-no-fix', { wait: 1500 }); await page.evaluate(() => window.__store.set({ liveMode: 'off' })); });
});
log('errors', errors.slice(0, 5));
await browser.close();
