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

async function boot(page: Page, tab = ''): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.route('**/valhalla1.openstreetmap.de/**', (r) =>
    r.fulfill({ path: 'tests/fixtures/valhalla-trip.json', contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [A, B] }) });
  });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('ep:seeded')) { sessionStorage.setItem('ep:seeded', '1'); }
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    if (!localStorage.getItem('ep:truck:settings:v1')) localStorage.setItem('ep:truck:settings:v1', JSON.stringify({ dieselPrice: 3.85 }));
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

  // By week: the week's big number is the sum of the saved costs
  await seg.getByRole('button', { name: 'By week' }).click();
  await expect(page.locator('.fp-weeks')).toBeVisible();
  await expect(page.locator('.fp-trip')).toBeHidden();
  const recs = Object.values(await saved(page));
  const sum = recs.reduce((s, r) => s + (r.costUsd ?? 0), 0);
  const gal = recs.reduce((s, r) => s + r.gallons, 0);
  const card = page.locator('.fp-weeks .week-card').first();
  await expect(card.locator('.week-gross strong')).toHaveText(`$${Math.round(sum).toLocaleString('en-US')}`);
  await expect(card.locator('.week-gross')).toContainText('weekly fuel');
  await expect(card.locator('.week-line')).toContainText(`${Math.round(gal)} gal`);
  await expect(card.locator('.week-line')).toContainText('2 loads');
  await expect(card.locator('.fuel-load')).toHaveCount(2);
  await expect(card.locator('.fuel-load').first()).toContainText('saved Dec 9');

  // Truck: labelled rows, the unit on the right, the note
  await seg.getByRole('button', { name: 'Truck' }).click();
  await expect(page.locator('.fp-weeks')).toBeHidden();
  await expect(page.locator('#tk-f-price')).toHaveValue('3.85');
  await expect(page.getByLabel('Diesel price')).toBeVisible();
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
