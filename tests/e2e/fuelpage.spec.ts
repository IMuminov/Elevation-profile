import { expect, test, type Page } from '@playwright/test';
import { fuelView, mockGeocodeAndRoute, mockMapNetwork } from './helpers';

// Part 5: the Fuel page — This trip · By week · Truck. Estimates are produced by the background job (Part 4), as in fuel.spec.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'B', weight: null, equipment: null, commodity: null, addedAt: '2026-12-08T15:00:00Z' };
const stop = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '80 COUNTY RD JERSEY CITY, NJ 07097';
const OC = '2201 E COLLEGE AVE OAK CREEK, WI 53154';
const DAL = '10 MAIN ST DALLAS, TX 75201';
const ATL = '500 PEACHTREE ST ATLANTA, GA 30303';
const A = { ...base, id: 'A', loadNo: 'A', rate: 2400, pickup: stop('12-08-2026 08:00', JC, '07097'), delivery: stop('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
const B = { ...base, id: 'B', addedAt: '2026-12-08T16:00:00Z', loadNo: 'B', rate: 1000, pickup: stop('12-11-2026', DAL, '75201'), delivery: stop('12-12-2026', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };

// the diesel price comes from the fill-ups: one at $3.85 the day before "now"
const FILL = { id: 'F0', gallons: 120, pricePerGal: 3.85, totalUsd: 462, when: '2026-12-08T12:00:00.000Z', whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: '2026-12-08T12:00:00.000Z' };

async function boot(page: Page, tab = '', fuelups: unknown[] | null = [FILL]): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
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
  });
  await page.goto(`/?debug${tab}`);
}

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ep:fuel:v1') ?? '{}') as Record<string, { gallons: number; costUsd: number | null }>);
async function estimated(page: Page): Promise<void> {
  for (let i = 0; i < 60 && Object.keys(await saved(page)).length < 2; i++) { await page.clock.runFor(2000); await page.waitForTimeout(150); }
  expect(Object.keys(await saved(page))).toHaveLength(2);
}
const openFuel = async (page: Page) => {
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Fuel' }).click();
  await expect(page.locator('.fuel-page')).toBeVisible();
};

test('phone: the three views switch, and By week adds up the saved estimates', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await expect(page.locator('.loads-page').getByRole('article').first()).toBeVisible();
  await estimated(page);
  await openFuel(page);
  await expect(page.getByRole('heading', { name: 'Fuel', level: 1 })).toBeVisible();
  const seg = page.locator('.fp-seg');
  await expect(seg).toBeVisible();

  // This trip (default): no route, so the "open the Map" card
  await expect(seg.getByRole('button', { name: 'This trip' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.tk-empty')).toContainText("Open a load's route on the Map");
  await expect(page.locator('.fp-weeks')).toBeHidden();
  await expect(page.locator('.tk-settings')).toBeHidden();
  await page.locator('.tk-empty').getByRole('button', { name: 'Open the Map' }).click();
  await expect(page.locator('.fuel-page')).toBeHidden();
  await openFuel(page);

  // By week: the week's big number is the sum of the costs (saved gallons × the fill-up price before each delivery)
  await seg.getByRole('button', { name: 'By week' }).click();
  await expect(page.locator('.fp-weeks')).toBeVisible();
  await expect(page.locator('.fp-trip')).toBeHidden();
  const recs = Object.values(await saved(page));
  const sum = recs.reduce((s, r) => s + Math.round(r.gallons * 385) / 100, 0);
  const gal = recs.reduce((s, r) => s + r.gallons, 0);
  const card = page.locator('.fp-weeks .week-card').first();
  await expect(card.locator('.week-gross strong')).toHaveText(`$${Math.round(sum).toLocaleString('en-US')}`);
  await expect(card.locator('.week-gross')).toContainText('fuel');
  await expect(card.locator('.week-line')).toContainText(`${Math.round(gal)} gal`);
  await expect(card.locator('.week-line')).toContainText('2 loads');
  await expect(card.locator('.fuel-load')).toHaveCount(2);
  await expect(card.locator('.fuel-load .load-times').first()).toHaveAttribute('title', 'Saved Dec 9');

  // Truck: labelled rows, the unit on the right, the note
  await seg.getByRole('button', { name: 'Truck' }).click();
  await expect(page.locator('.fp-weeks')).toBeHidden();
  await expect(page.locator('#tk-f-weight')).toBeVisible();
  await expect(page.locator('#tk-f-price')).toHaveCount(0); // no diesel price setting: it comes from the fill-ups
  await expect(page.locator('.tk-settings')).toContainText('A load keeps the fuel estimate it was saved with');
});

test('rail: the weeks and the trip cards are shown together, without the segmented control', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await boot(page, '&tab=fuel');
  await estimated(page);
  await expect(page.locator('.fuel-page')).toBeVisible();
  await expect(page.locator('.fp-seg')).toBeHidden();
  await expect(page.locator('.fp-weeks .week-card').first()).toBeVisible();
  await expect(page.locator('.fp-trip')).toBeVisible();
  await expect(page.locator('.tk-settings')).toBeVisible();
  const [w, t] = await Promise.all([page.locator('.fp-weeks').boundingBox(), page.locator('.fp-main').boundingBox()]);
  expect(w!.x + w!.width).toBeLessThanOrEqual(t!.x + 1); // side by side
  await fuelView(page, 'Truck'); // no-op on the rail
});

test("a load's saved estimate is the trip cost when its route is on the map", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await expect(page.locator('.loads-page').getByRole('article').first()).toBeVisible();
  await estimated(page);
  const rec = (await saved(page))['A']!;
  const card = page.locator('.loads-page').getByRole('article', { name: /Jersey City/ });
  await card.getByRole('button').first().click();
  await card.getByRole('button', { name: 'Show route on map' }).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().routeSource.kind)).toBe('load');
  await expect.poll(() => page.evaluate(() => window.__store!.get().routes.length), { timeout: 30_000 }).toBeGreaterThan(0);
  await openFuel(page);
  await expect(page.locator('.fp-trip-card .fp-card-title')).toContainText('Jersey City');
  await expect(page.locator('[data-metric="totalFuel"]')).toHaveText(String(rec.gallons >= 100 ? Math.round(rec.gallons).toLocaleString('en-US') : rec.gallons.toFixed(1)), { timeout: 30_000 });
  await expect(page.locator('.fp-trip-card')).toContainText('Saved with the load');
});

// Diesel fill-ups logged in the bot ("Fill up" button) are listed on the Fuel page.
const FILLUPS = [
  { id: 'F1', gallons: 100, pricePerGal: 4, totalUsd: 400, retailPerGal: 4.5, receiptNo: '777', odometer: null, when: '2026-12-02', whenIsNow: false, location: { lat: null, lng: null, label: '68801', source: 'place' }, addedAt: '2026-12-03T10:00:00Z' },
  { id: 'F2', gallons: 112.4, pricePerGal: 3.459, totalUsd: 388.79, odometer: 812345, when: '2026-12-08T15:45', whenIsNow: false, location: { lat: 40.92, lng: -98.34, label: 'Grand Island, NE', source: 'place' }, addedAt: '2026-12-08T21:00:00Z' },
];

test('phone: the Fill-ups view lists the bot\'s fill-ups, newest first, with totals and a Maps link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', FILLUPS);
  await openFuel(page);
  const seg = page.locator('.fp-seg');
  await seg.getByRole('button', { name: 'Fill-ups' }).click();
  await expect(seg.getByRole('button', { name: 'Fill-ups' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.fp-fillups')).toBeVisible();
  await expect(page.locator('.fp-weeks')).toBeHidden();
  await expect(page.locator('.fp-trip')).toBeHidden();
  const rows = page.locator('.fp-fillups article');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('.fp-fill-totals .stat-box')).toHaveText(['Spent$788.792 fill-ups', 'Diesel212 gal', 'Average$3.714per gal', 'Saved$50.00vs pump price']);
  await expect(rows.nth(0)).toContainText('Dec 8 · 3:45 PM');
  await expect(rows.nth(0)).toContainText('112.4 gal × $3.459 · 812,345 mi');
  await expect(rows.nth(0)).toContainText('$388.79');
  await rows.nth(0).getByRole('button').click(); // the row opens for the receipt and the Maps link
  await expect(rows.nth(0).getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  await rows.nth(1).getByRole('button').click();
  await expect(rows.nth(1).getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  const link = rows.nth(0).getByRole('link', { name: /Grand Island, NE/ });
  await expect(link).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=40.92,-98.34');
  await expect(rows.nth(1)).toContainText('Dec 2');
  await expect(rows.nth(1)).toContainText('68801');
  await expect(rows.nth(1)).toContainText('Pump $4.500/gal · saved $50.00 · receipt #777');
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // the other views do not show them
  await seg.getByRole('button', { name: 'By week' }).click();
  await expect(page.locator('.fp-fillups')).toBeHidden();
  await seg.getByRole('button', { name: 'Truck' }).click();
  await expect(page.locator('.fp-fillups')).toBeHidden();
});

test('rail: the fill-ups sit under the weeks; an older bot without them shows how to add one', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await boot(page, '&tab=fuel', FILLUPS);
  await expect(page.locator('.fp-fillups article')).toHaveCount(2);
  const [w, f, t] = await Promise.all([page.locator('.fp-weeks').boundingBox(), page.locator('.fp-fillups').boundingBox(), page.locator('.fp-main').boundingBox()]);
  expect(f!.y).toBeGreaterThanOrEqual(w!.y + w!.height - 1); // below the weeks
  expect(f!.x + f!.width).toBeLessThanOrEqual(t!.x + 1); // in the left column, beside the trip cards
});

test('a bot without fill-ups shows how to add one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', null);
  await openFuel(page);
  await page.locator('.fp-seg').getByRole('button', { name: 'Fill-ups' }).click();
  await expect(page.locator('.fp-fillups')).toContainText('No fill-ups yet. Tap ⛽ Fill up in your bot to add one.');
});

test('the fill-ups are kept on this device: with the bot unreachable, a reload still shows them', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', FILLUPS);
  await openFuel(page);
  await page.locator('.fp-seg').getByRole('button', { name: 'Fill-ups' }).click();
  await expect(page.locator('.fp-fillups article')).toHaveCount(2);
  await expect(page.locator('.fp-fillups')).toContainText('Saved on this device · last synced');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ep:fillups:v1') ?? '{}').items.length)).toBe(2);

  // the bot goes away (a later route wins), then the page is reloaded on the Fuel tab
  await page.route(`${API}/**`, (r) => r.abort());
  await page.goto('/?debug&tab=fuel');
  await page.locator('.fp-seg').getByRole('button', { name: 'Fill-ups' }).click();
  await expect(page.locator('.fp-fillups article')).toHaveCount(2);
  await expect(page.locator('.fp-fillups article').first()).toContainText('Dec 8 · 3:45 PM');
  await expect(page.locator('.fp-offline')).toContainText('The bot could not be reached: these are the fill-ups saved on this device');
});

test('logged out: the saved fill-ups are still listed, and the page asks to log in for new ones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '', FILLUPS);
  await openFuel(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ep:fillups:v1') !== null)).toBe(true);
  await page.addInitScript(() => localStorage.removeItem('ep:loads-auth')); // runs after boot()'s script, which sets the login on every load
  await page.goto('/?debug&tab=fuel');
  await page.locator('.fp-seg').getByRole('button', { name: 'Fill-ups' }).click();
  await expect(page.locator('.fp-fillups article')).toHaveCount(2);
  await expect(page.locator('.fp-fillups')).toContainText('Log in on the Loads page to check for new ones');
  await expect(page.locator('.fp-offline')).toHaveCount(0);
});
