import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, openDataItem, openAdvanced, openFuelNow, openSettings, weeksPage, settled } from './helpers';

// What the Trips page held (Days · Fill-ups · Recorded), now on Weeks → Data since docs/WEEKS_TRIPS_PLAN.md Part 12, and
// Today → Fuel now (design Part 8). Estimates are produced by the background job, as in fuel.spec.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'B', weight: null, equipment: null, commodity: null, addedAt: '2026-12-08T15:00:00Z' };
const stop = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '100 TEST RD JERSEY CITY, NJ 07097';
const OC = '500 E SAMPLE AVE OAK CREEK, WI 53154';
const DAL = '10 MAIN ST DALLAS, TX 75201';
const ATL = '500 PEACHTREE ST ATLANTA, GA 30303';
const A = { ...base, id: 'A', loadNo: 'A', rate: 2400, pickup: stop('12-08-2026 08:00', JC, '07097'), delivery: stop('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
const B = { ...base, id: 'B', addedAt: '2026-12-08T16:00:00Z', loadNo: 'B', rate: 1000, pickup: stop('12-11-2026', DAL, '75201'), delivery: stop('12-12-2026', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };

// the diesel price comes from the fill-ups: one at $3.85 the day before "now"
const FILL = { id: 'F0', gallons: 120, pricePerGal: 3.85, totalUsd: 462, when: '2026-12-08T12:00:00.000Z', whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: '2026-12-08T12:00:00.000Z' };

async function boot(page: Page, tab = '', fuelups: unknown[] | null = [FILL], time = '2026-12-09T15:00:00Z'): Promise<void> {
  await page.clock.install({ time: new Date(time) });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.route('**/valhalla1.openstreetmap.de/**', (r) =>
    r.fulfill({ path: 'tests/fixtures/valhalla-trip.json', contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [A, B], ...(fuelups ? { fuelups } : {}) }) });
  });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('ep:seeded')) { sessionStorage.setItem('ep:seeded', '1'); }
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1'); // load B is live on this day: live navigation would ask
  });
  await page.goto(`/?debug${tab}`);
}

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ep:fuel:v1') ?? '{}') as Record<string, { gallons: number; mpg: number; costUsd: number | null }>);
async function estimated(page: Page): Promise<void> {
  for (let i = 0; i < 60 && Object.keys(await saved(page)).length < 2; i++) { await page.clock.runFor(2000); await page.waitForTimeout(150); }
  expect(Object.keys(await saved(page))).toHaveLength(2);
}
test('phone: Weeks → Data lists the sources; Recorded days has the import and the bot check; the truck settings are on Settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  const rec = await openDataItem(page, 'Recorded days');
  await expect(rec.getByRole('button', { name: /^Import files The exported/ })).toBeVisible();
  await expect(rec.getByRole('button', { name: /^Check the bot Read/ })).toBeVisible();
  await expect(rec.getByRole('region', { name: 'Recorded days', exact: true })).toBeVisible();
  await expect(page.getByText('Estimated', { exact: true })).toHaveCount(0);

  await openSettings(page);
  await expect(page.getByRole('button', { name: /^Cruising speed/ })).toBeVisible();
  await expect(page.locator('#tk-f-price')).toHaveCount(0); // no diesel price setting: it comes from the fill-ups
  await expect(page.locator('.ns-page[data-page="settings"]')).toContainText('The weight comes from each load');
  // the settings the fill-ups replaced are under Advanced
  const adv = await openAdvanced(page);
  await expect(adv.getByRole('button', { name: /^Gross vehicle weight/ })).toBeVisible();
  await expect(adv.getByRole('button', { name: /^Typical fuel economy/ })).toBeVisible();
  await expect(page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^(Import files|Check the bot|Recorded days)/ })).toHaveCount(0);
});

test('Today → Fuel now with no route shows only the empty card (the Drive rows are exercised in truck.spec)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // After both deliveries, Today has no active load to route automatically.
  await boot(page, '', [FILL], '2026-12-15T15:00:00Z');
  const now = await openFuelNow(page);
  // with no route the cards are replaced by the empty card; the Drive list shows once there is a route (see truck.spec)
  await expect(now.locator('.tk-empty')).toBeVisible();
  await expect(now.getByRole('switch', { name: /Track fuel on this drive/ })).toBeHidden();
  // the fuel in the tank shows without a route; with no recording since the fill-up it says it is not known yet
  await expect(now.getByText('Fuel in the tank')).toBeVisible();
  await expect(now.getByText('Not known yet: no driving recorded since the last full fill-up')).toBeVisible();
  await expect(now.getByText('Last fill-up')).toBeVisible();
  // Back returns to Today
  await page.locator('.ns-page[data-page="today"] .ns-layer .ns-back').click();
  await expect(page.locator('.ns-page[data-page="today"] .ns-layer')).toHaveCount(0);
});

test('iPad: the old Trips address opens Weeks; Data → Fill-ups, and Settings opens', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await boot(page, '&tab=trips');
  await expect(weeksPage(page)).toBeVisible();
  await expect(page.locator('.fuel-page')).toHaveCount(0);
  await openDataItem(page, 'Fill-ups');
  await expect(page.locator('.fp-fillups')).toBeVisible();
  await openSettings(page);
  await expect(page.getByRole('button', { name: /^Cruising speed/ })).toBeVisible();
});

test("a load's saved estimate is the trip cost when its route is on the map", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '&tab=weeks');
  await expect(weeksPage(page).locator('.wk-card').first()).toBeVisible();
  await estimated(page);
  const rec = (await saved(page))['A']!;
  await weeksPage(page).locator('.wk-card[data-trip="A"]').click();
  await weeksPage(page).getByRole('button', { name: /^Open the route on the Map/ }).click();
  // the Map shows once the stops are geocoded: wait for it, or the page change lands after the next step
  await expect(page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page', { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource)).toEqual({ kind: 'load', loadId: 'A' });
  await expect.poll(() => page.evaluate(() => window.__store!.get().routes.length), { timeout: 30_000 }).toBeGreaterThan(0);
  const now = await openFuelNow(page);
  await expect(now.locator('.fp-trip-card .fp-card-title')).toContainText('Jersey City');
  await expect(now.locator('[data-metric="totalFuel"]')).toHaveText(String(rec.gallons >= 100 ? Math.round(rec.gallons).toLocaleString('en-US') : rec.gallons.toFixed(1)), { timeout: 30_000 });
  await expect(now.locator('.fp-trip-card')).toContainText('Saved with the load');
});

// Diesel fill-ups logged in the bot ("Fill up" button) are listed on Weeks → Data → Fill-ups.
const FILLUPS = [
  { id: 'F1', gallons: 100, pricePerGal: 4, totalUsd: 400, retailPerGal: 4.5, receiptNo: '777', odometer: null, when: '2026-12-02', whenIsNow: false, location: { lat: null, lng: null, label: '68801', source: 'place' }, addedAt: '2026-12-03T10:00:00Z' },
  { id: 'F2', gallons: 112.4, pricePerGal: 3.459, totalUsd: 388.79, odometer: 1045, when: '2026-12-08T15:45', whenIsNow: false, location: { lat: 40.92, lng: -98.34, label: 'Grand Island, NE', source: 'place' }, addedAt: '2026-12-08T21:00:00Z' },
];

const fillupsTab = async (page: Page) => {
  await openDataItem(page, 'Fill-ups');
  await expect(page.locator('.fp-fillups')).toBeVisible();
};

test("phone: Fill-ups shows this week's fill-ups, steps to older weeks, and a row opens a sheet with a Maps link", async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('ep:times')) localStorage.setItem('ep:times', 'eastern'); });
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', FILLUPS);
  await fillupsTab(page);
  const fill = page.locator('.fp-fillups');
  // this week (Dec 7 – 13): the Dec 8 fill-up only
  await expect(fill.locator('.ns-stepper-label')).toContainText('This week');
  await expect(fill.locator('.ns-hero-value')).toHaveText('$389');
  await expect(fill.locator('.ns-hero-sub')).toHaveText('1 fill-up · 112 gal');
  await expect(fill.locator('.ns-fig')).toHaveText(['Avg price$3.46', 'Fill-ups1']);
  const rows = fill.locator('.ns-row-btn');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toBeVisible();
  expect((await rows.first().boundingBox())!.height).toBeGreaterThanOrEqual(56);
  await expect(rows.first()).toContainText('Grand Island, NE');
  await expect(rows.first()).toContainText('Dec 8 · 4:45 PM'); // 3:45 PM at the pump (Central), shown on Eastern time
  await expect(rows.first()).toContainText('$389');
  await page.screenshot({ path: 'tests/e2e/shots/fuel-fillups-phone.png' });
  await rows.first().click(); // the sheet: price, odometer and the Maps link
  const sheet = page.locator('.ns-sheet');
  await expect(sheet).toContainText('112.4 gal × $3.46 · 1,045 mi since last fill-up');
  await expect(sheet).toContainText('$388.79');
  const link = sheet.getByRole('link', { name: /Grand Island, NE/ });
  await expect(link).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=40.92,-98.34');
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(rows.first()).toBeFocused(); // focus returns to the row

  // last week (Nov 30 – Dec 6): the Dec 2 fill-up with the pump price, savings and receipt
  await fill.getByRole('button', { name: 'Older week' }).click();
  await expect(fill.locator('.ns-stepper-label')).toContainText('Last week');
  await expect(fill.locator('.ns-hero-value')).toHaveText('$400');
  await expect(fill.locator('.ns-fig')).toHaveText(['Avg price$4.00', 'Fill-ups1', 'Saved$50']);
  await fill.locator('.ns-row-btn').first().click();
  await expect(page.locator('.ns-sheet')).toContainText('68801');
  await expect(page.locator('.ns-sheet')).toContainText('Pump $4.50/gal · saved $50.00 · receipt #777');
  await page.keyboard.press('Escape');
  await fill.getByRole('button', { name: 'Newer week' }).click();
  await expect(fill.locator('.ns-stepper-label')).toContainText('This week');
  await expect(fill).toContainText('Saved on this device · last synced');
  await expect(page.getByText('Fill-ups', { exact: true }).first()).toBeVisible();
});

test('phone, Saturday: Fill-ups still names the current week "This week" and the one before "Last week" (D1)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', FILLUPS, '2026-12-12T15:00:00Z');
  await fillupsTab(page);
  const label = page.locator('.fp-fillups .ns-stepper-label');
  await expect(label).toContainText('This week');
  await expect(label).toContainText('Dec 7 – 13');
  await page.locator('.fp-fillups').getByRole('button', { name: 'Older week' }).click();
  await expect(label).toContainText('Last week');
  await expect(label).toContainText('Nov 30 – Dec 6');
});

// three fill-ups with odometers (two intervals) and two receipts with a pump price
const CHARTED = [
  { id: 'C1', gallons: 100, pricePerGal: 3.8, totalUsd: 380, retailPerGal: 4.2, odometer: 480, when: '2026-12-01T08:00', whenIsNow: false, location: { lat: null, lng: null, label: 'Joplin, MO' }, addedAt: '2026-12-01T14:00:00Z' },
  { id: 'C2', gallons: 100, pricePerGal: 3.6, totalUsd: 360, retailPerGal: 4.0, odometer: 650, when: '2026-12-04T08:00', whenIsNow: false, location: { lat: null, lng: null, label: 'Amarillo, TX' }, addedAt: '2026-12-04T14:00:00Z' },
  { id: 'C3', gallons: 110, pricePerGal: 3.5, totalUsd: 385, odometer: 650, when: '2026-12-08T08:00', whenIsNow: false, location: { lat: null, lng: null, label: 'Tulsa, OK' }, addedAt: '2026-12-08T14:00:00Z' },
];

// these made-up fill-ups are from before the truck change, so they are the Freightliner's
const onFreightliner = (page: Page) => page.addInitScript(() => {
  if (!localStorage.getItem('ep:truck:settings:v1')) localStorage.setItem('ep:truck:settings:v1', '{"truck":"freightliner"}');
});

for (const theme of ['light', 'dark'] as const) {
  test(`phone: Fill-ups charts MPG between fill-ups (G4) and price paid vs pump (G5) above the week (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme });
    await onFreightliner(page);
    await boot(page, '', CHARTED);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await fillupsTab(page);
    const fill = page.locator('.fp-fillups');
    const line = fill.locator('.viz-line');
    await expect(line).toContainText('MPG between fill-ups');
    // measured fill-ups replace the assumed Typical line: (622 + 622) ground mi / (100 + 110) gal = 5.9
    await expect(line.locator('.viz-ref-key')).toContainText('Your average 5.9');
    // the later fill-up's trip miles (dash trip counter, reset at every fill-up: × 33/34.5 to ground miles) over the later fill-up's gallons
    const pts = line.getByRole('listitem');
    await expect(pts).toHaveCount(2);
    await expect(pts.nth(0)).toHaveAttribute('aria-label', 'Dec 1 → Dec 4, 622 mi on 100 gal: 6.2');
    await expect(pts.nth(1)).toHaveAttribute('aria-label', 'Dec 4 → Dec 8, 622 mi on 110 gal: 5.7');
    await expect(pts.nth(1).locator('.viz-pt-val')).toHaveText('5.7'); // the last value is labelled
    const db = fill.locator('.viz-db');
    const rows = db.getByRole('listitem');
    await expect(rows).toHaveCount(2); // the Dec 8 fill-up has no pump price
    await expect(rows.nth(0)).toHaveAttribute('aria-label', 'Dec 4, Amarillo, TX: paid $3.60, pump $4.00, $40 saved');
    await expect(db.locator('.viz-note')).toHaveText('Saved $80 on these 2 fill-ups.');
    // the charts sit above the week's stepper, the list stays per week
    const chartBox = (await db.boundingBox())!, stepBox = (await fill.locator('.ns-stepper').boundingBox())!;
    expect(chartBox.y).toBeLessThan(stepBox.y);
    for (const h of await fill.locator('.viz-pt, .viz-db-row').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(43.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await settled(page);
    const r = await new AxeBuilder({ page }).include('.fp-fillups').analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    if (theme === 'light') await fill.locator('.fp-charts').screenshot({ path: 'tests/e2e/shots/fuel-fillups-charts-phone.png' });
  });
}

test('phone: with trip miles only on the earlier fill-up and one pump price, both Fill-ups charts say what they need instead of plotting', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // the trip miles belong to the stretch BEFORE the fill-up they are on: on the earlier one they measure nothing here
  await boot(page, '', FILLUPS.map((f) => ({ ...f, odometer: f.id === 'F1' ? 1045 : null })));
  await fillupsTab(page);
  const fill = page.locator('.fp-fillups');
  await expect(fill.locator('.viz-line .viz-empty')).toContainText('Two fill-ups in a row, the later one with its trip miles, are needed');
  await expect(fill.locator('.viz-db .viz-empty')).toContainText('two are needed to compare');
  await expect(fill.locator('.viz-pt, .viz-db-row')).toHaveCount(0);
});

test('a bot without fill-ups shows how to add one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', null);
  await fillupsTab(page);
  await expect(page.locator('.fp-fillups')).toContainText('No fill-ups yet. Tap ⛽ Fill up in your bot to add one.');
});

test('the old Fuel address opens Weeks, where Data → Fill-ups lists them', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '&tab=fuel', FILLUPS);
  await expect(weeksPage(page)).toBeVisible();
  await fillupsTab(page);
  await expect(page.locator('.fp-fillups .ns-row-btn')).toHaveCount(1);
});

test('the fill-ups are kept on this device: with the bot unreachable, a reload still shows them', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('ep:times')) localStorage.setItem('ep:times', 'eastern'); });
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', FILLUPS);
  await fillupsTab(page);
  await expect(page.locator('.fp-fillups .ns-row-btn')).toHaveCount(1);
  await expect(page.locator('.fp-fillups')).toContainText('Saved on this device · last synced');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ep:fillups:v1') ?? '{}').items.length)).toBe(2);

  // the bot goes away (a later route wins), then the page is reloaded
  await page.route(`${API}/**`, (r) => r.abort());
  await page.goto('/?debug&tab=weeks');
  await fillupsTab(page);
  await expect(page.locator('.fp-fillups .ns-row-btn')).toHaveCount(1);
  await expect(page.locator('.fp-fillups .ns-row-btn').first()).toContainText('Dec 8 · 4:45 PM');
  await expect(page.locator('.fp-offline')).toContainText('The bot could not be reached: these are the fill-ups saved on this device');
});

test('logged out: the saved fill-ups are still listed, and the page asks to log in for new ones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', FILLUPS);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ep:fillups:v1') !== null)).toBe(true);
  await page.addInitScript(() => localStorage.removeItem('ep:loads-auth')); // runs after boot()'s script, which sets the login on every load
  await page.goto('/?debug&tab=weeks');
  await fillupsTab(page);
  await expect(page.locator('.fp-fillups .ns-row-btn')).toHaveCount(1);
  await expect(page.locator('.fp-fillups')).toContainText('Log in on the Weeks page to check for new ones');
  await expect(page.locator('.fp-offline')).toHaveCount(0);
});

test('Today opens the active load in Fuel now with the same forecast and gallons', async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 1024, height: 1366 });
  await boot(page);
  await estimated(page);
  const today = page.locator('.ns-page[data-page="today"]');
  const row = today.getByRole('button', { name: /Planned fuel/ });
  await expect(row).toBeVisible();
  const id = await row.evaluate(el => el.closest('[data-forecast-id]')?.getAttribute('data-forecast-id'));
  expect(id).toBeTruthy();
  const rec = (await saved(page))['A']!;
  await expect(row).toContainText(rec.gallons.toFixed(1) + ' gal');
  await expect(today.locator('.td-ct-v').nth(1)).toHaveText(rec.mpg.toFixed(1));
  await page.screenshot({ path: info.outputPath('today-plan.png') });
  await row.click();
  const now = today.locator('.fp-nowscreen').first();
  await expect(now).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource)).toEqual({kind:'load',loadId:'A'});
  await expect(now.locator('[data-forecast-id]')).toHaveAttribute('data-forecast-id', id!, {timeout:30000});
  await expect(now.locator('.fp-trip-card')).toContainText('Saved with the load');
  await expect(now.locator('[data-metric="tripMpg"]')).toHaveText(rec.mpg.toFixed(1));
  await page.setViewportSize({ width: 1366, height: 1024 });
  await expect(now).toBeVisible();
  await page.screenshot({ path: info.outputPath('fuel-plan.png') });
});

// Owner, 2026-12-25: Settings → Local times
test('with Local times on, a fill-up is on the clock at the pump', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ep:times', 'local'));
  await boot(page, '', FILLUPS);
  await fillupsTab(page);
  await expect(page.locator('.fp-fillups .ns-row-btn').first()).toContainText('Dec 8 · 3:45 PM');
});
