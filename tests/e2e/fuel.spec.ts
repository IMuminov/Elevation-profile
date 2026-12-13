import { expect, test, type Page } from '@playwright/test';
import { gotoAddress, mockGeocodeAndRoute, mockMapNetwork, goTab } from './helpers';

// Part 4: each load's fuel estimate is calculated once in the background and saved.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'B', weight: null, equipment: null, commodity: null, addedAt: '2026-12-08T15:00:00Z' };
const stop = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '80 COUNTY RD JERSEY CITY, NJ 07097';
const OC = '2201 E COLLEGE AVE OAK CREEK, WI 53154';
const DAL = '10 MAIN ST DALLAS, TX 75201';
const ATL = '500 PEACHTREE ST ATLANTA, GA 30303';
// "now" is Wed 2026-12-09 10:00 in New York; both loads are in the open "This week" card
const A = { ...base, id: 'A', loadNo: 'A', rate: 2400, pickup: stop('12-08-2026 08:00', JC, '07097'), delivery: stop('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
const B = { ...base, id: 'B', addedAt: '2026-12-08T16:00:00Z', loadNo: 'B', rate: 1000, pickup: stop('12-11-2026', DAL, '75201'), delivery: stop('12-12-2026', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };

interface Counters { routes: number; loadsFetches: number; posts: Array<{ id: string; replace: boolean; body: { gallons: number; costUsd: number | null } }> }

// the diesel price comes from the fill-ups the bot returns: one at $3.85 the day before "now"
const FILL = { id: 'F1', gallons: 120, pricePerGal: 3.85, totalUsd: 462, when: '2026-12-08T12:00:00.000Z', whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: '2026-12-08T12:00:00.000Z' };

async function boot(page: Page, opts: { loads?: unknown[]; fuelups?: unknown[]; routeStatus?: () => number; botFuel?: Record<string, unknown> } = {}): Promise<Counters> {
  const n: Counters = { routes: 0, loadsFetches: 0, posts: [] };
  const loads = opts.loads ?? [A, B];
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1')); // a load is live on this day: the safety dialog would steal clicks
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.route('**/valhalla1.openstreetmap.de/**', async (r) => {
    // count only the fuel job's requests (one route, no alternates, tolls allowed); the app-start routing of the live
    // load (DECISIONS 2026-12-11) asks for alternates and a toll-avoiding route, and is not a fuel estimate
    const q = JSON.parse(new URL(r.request().url()).searchParams.get('json') ?? '{}') as { alternates?: number; costing_options?: { truck?: { exclude_tolls?: boolean } } };
    if (!q.alternates && !q.costing_options?.truck?.exclude_tolls) n.routes++;
    const status = opts.routeStatus?.() ?? 200;
    if (status !== 200) return r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"down"}' });
    return r.fulfill({ path: 'tests/fixtures/valhalla-trip.json', contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
  });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-allow-methods': 'GET, POST' };
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const u = new URL(r.request().url());
    if (r.request().method() === 'POST') { // the bot's fuel storage: keep what was posted, as the bot does
      const id = decodeURIComponent(u.pathname.split('/').at(-2) ?? '');
      const body = r.request().postDataJSON() as { gallons: number; costUsd: number | null };
      n.posts.push({ id, replace: u.searchParams.get('replace') === '1', body });
      if (opts.botFuel) opts.botFuel[id] = body;
      return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ saved: true, record: body }) });
    }
    n.loadsFetches++;
    const fuelups = opts.fuelups ?? [FILL];
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(opts.botFuel ? { loads, fuel: opts.botFuel, fuelups } : { loads, fuelups }) });
  });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('ep:seeded')) { sessionStorage.clear(); sessionStorage.setItem('ep:seeded', '1'); }
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
  });
  await gotoAddress(page, '/?debug&tab=money');
  return n;
}

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ep:fuel:v1') ?? '{}') as Record<string, { gallons: number; costUsd: number | null; addressesHash: string }>);
const done = async (page: Page, count: number) => {
  for (let i = 0; i < 60 && Object.keys(await saved(page)).length < count; i++) {
    await page.clock.runFor(2000);
    await page.waitForTimeout(150);
  }
  expect(Object.keys(await saved(page))).toHaveLength(count);
};

test('each load is estimated once in the background and saved; a reload does not recalculate', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const n = await boot(page);
  const p = page.locator('.ns-page[data-page="money"]');
  await expect(p.getByRole('article').first()).toBeVisible();
  await done(page, 2);
  const first = await saved(page);
  expect(first['A']!.gallons).toBeGreaterThan(50);
  expect(first['A']!.costUsd).toBeNull(); // only gallons are saved; the price comes from the fill-ups when shown
  // the row shows the saved figures and the note
  const card = p.getByRole('article', { name: /Live\. Jersey City/ });
  await card.getByRole('button').first().click();
  await expect(card).toContainText('Fuel (estimate)');
  await expect(card.locator('.stat-box').nth(1)).toContainText('Net');
  await expect(card.locator('.load-net')).toHaveText(/^net \$/);
  await expect(card).toContainText('calculated once');
  await expect(card).toContainText('× $3.85/gal (fill-up');
  await expect(card).toContainText('in the 7 days before delivery');
  await expect(card).toContainText('mpg');
  // the week's hero has a net now that a load has its fuel
  await expect(p.locator('.ns-hero-value').first()).toHaveText(/^\$[\d,]+$/);
  const routesBefore = n.routes;
  expect(routesBefore).toBeGreaterThanOrEqual(2);
  await page.reload();
  await goTab(page, 'money'); // a reload of ?tab=money opens Weeks now (Part 6)
  await expect(p.getByRole('article').first()).toBeVisible();
  await page.clock.runFor(30_000);
  await page.waitForTimeout(300);
  expect(n.routes).toBe(routesBefore); // nothing was calculated again
  expect(await saved(page)).toEqual(first);
});

test('with no fill-ups the gallons are saved and the cost appears once the bot has a fill-up', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fuelups: unknown[] = [];
  await boot(page, { loads: [A], fuelups });
  const p = page.locator('.ns-page[data-page="money"]');
  await done(page, 1);
  const before = (await saved(page))['A']!;
  expect(before.costUsd).toBeNull();
  const card = p.getByRole('article').first();
  await card.getByRole('button').first().click();
  await expect(card).toContainText('No diesel fill-ups yet');
  fuelups.push(FILL);
  await page.reload();
  await goTab(page, 'money'); // a reload of ?tab=money opens Weeks now (Part 6)
  await card.getByRole('button').first().click();
  await expect(card).toContainText('Fuel (estimate)');
  await expect(card).toContainText('× $3.85/gal');
  expect((await saved(page))['A']!.gallons).toBe(before.gallons); // not re-run
});

test('a failed estimate offers Retry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let status = 500;
  await boot(page, { loads: [A], routeStatus: () => status });
  const p = page.locator('.ns-page[data-page="money"]');
  const card = p.getByRole('article').first();
  await card.getByRole('button').first().click();
  await expect(card).toContainText('Calculating fuel');
  for (let i = 0; i < 12; i++) { await page.clock.runFor(30_000); await page.waitForTimeout(200); }
  await expect(card).toContainText('Fuel estimate failed');
  status = 200;
  await card.getByRole('button', { name: 'Retry' }).click();
  await done(page, 1);
  await expect(card).toContainText('calculated once');
});

test('changed addresses mark the estimate stale; Recalculate replaces it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const loads: unknown[] = [A];
  await boot(page, { loads });
  const p = page.locator('.ns-page[data-page="money"]');
  await done(page, 1);
  const hash = (await saved(page))['A']!.addressesHash;
  loads[0] = { ...A, delivery: stop('12-10-2026 18:00', '1 NEW RD MILWAUKEE, WI 53202', '53202') };
  await p.getByRole('button', { name: 'Refresh' }).click();
  const card = p.getByRole('article').first();
  await card.getByRole('button').first().click();
  await expect(card).toContainText('Addresses changed');
  expect((await saved(page))['A']!.addressesHash).toBe(hash); // nothing recalculated on its own
  await card.getByRole('button', { name: 'Recalculate' }).click();
  await expect.poll(async () => (await saved(page))['A']!.addressesHash, { timeout: 20_000 }).not.toBe(hash);
  await expect(card).toContainText('calculated once');
});

test('the bot keeps the estimates: a new one is saved there, and another device shows it without calculating', async ({ page, browser }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  const botFuel: Record<string, unknown> = {};
  const n = await boot(page, { loads: [A], botFuel });
  await done(page, 1);
  await expect.poll(() => n.posts.length).toBe(1);
  expect(n.posts[0]).toMatchObject({ id: 'A', replace: false });
  const mine = (await saved(page))['A']!;
  expect((botFuel['A'] as { gallons: number }).gallons).toBe(mine.gallons);

  // a second device (a fresh browser profile) gets the bot's record and never routes anything
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const other = await ctx.newPage();
  const n2 = await boot(other, { loads: [A], botFuel });
  await expect(other.locator('.ns-page[data-page="money"]').getByRole('article').first()).toBeVisible();
  await expect.poll(async () => (await saved(other))['A']?.gallons).toBe(mine.gallons);
  await other.clock.runFor(30_000);
  await other.waitForTimeout(300);
  expect(n2.routes).toBe(0);
  expect(n2.posts).toEqual([]);
  await ctx.close();
});
