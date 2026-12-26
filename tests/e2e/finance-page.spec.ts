import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, openDataItem, openTripSub, settled } from './helpers';

// What the Money page held, on Weeks since docs/WEEKS_TRIPS_PLAN.md Part 12: the week (Weeks → Week), the load sheet
// (the trip's screen and its receipt), the costs (Data → Costs, the + button). "Now" is Wed 2026-12-09 10:00 in New York; the week is Dec 7 – 13.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'MADE-UP FREIGHT', weight: null, equipment: null, commodity: null, text: 'Load# x', addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z' };
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '100 TEST RD JERSEY CITY, NJ 07097';
const OC = '500 E SAMPLE AVE OAK CREEK, WI 53154';
const DAL = '10 MAIN ST DALLAS, TX 75201';
const ATL = '500 PEACHTREE ST ATLANTA, GA 30303';
// the story load: $2,400 gross; its fuel is the closed fill-up interval it lies in (the two full fill-ups below, nothing
// else driven between them), so its net is $2,400 − 12% − $500 = $1,612 (docs/WEEKS_TRIPS_PLAN.md §4.4, §4.6)
const STORY = { ...base, id: 'MADE-LOAD-1', loadNo: 'MADE-LOAD-1', rate: 2400, pickup: stopOf('12-08-2026 08:00', JC, '07097'), delivery: stopOf('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
// booked for Friday: its fuel is its plan (the saved estimate, priced at the fill-ups) until it is driven
const NEXT = { ...base, id: 'T2', loadNo: 'T2', rate: 1000, pickup: stopOf('12-11-2026', DAL, '75201'), delivery: stopOf('12-12-2026', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };
const LAST = { ...base, id: 'T3', loadNo: 'T3', rate: 1500, pickup: stopOf('12-02-2026 08:00', DAL, '75201'), delivery: stopOf('12-03-2026 09:00', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };
// two made-up full fill-ups: Saturday of last week, and Wednesday at "now" (it closes the interval the story load is in)
const FUELUPS = [
  { id: 'F1', when: '2026-12-05T12:00', tz: 'America/New_York', gallons: 120, pricePerGal: 3.8, totalUsd: 456, whenIsNow: false, location: { label: 'Somewhere, PA' }, addedAt: '2026-12-05T17:00:00Z' },
  { id: 'F2', when: '2026-12-09T10:00', tz: 'America/New_York', gallons: 130, pricePerGal: 3.85, totalUsd: 500, whenIsNow: false, location: { label: 'Somewhere, OH' }, addedAt: '2026-12-09T15:00:00Z' },
];

async function boot(page: Page, opts: { loggedIn?: boolean; path?: string; settlements?: unknown[]; time?: string } = {}) {
  // the clock stands still: the story load is live, and a running clock would move it past Wednesday's fill-up into the
  // open stretch (a cent of pending fuel a few seconds later); timers still run
  await page.clock.setFixedTime(new Date(opts.time ?? '2026-12-09T15:00:00Z'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [LAST, NEXT, STORY], fuelups: FUELUPS, ...(opts.settlements ? { settlements: opts.settlements } : {}) }) });
  });
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1')); // the story load is live: live navigation would ask
  // the Week view (the page opens on Trips when no view is remembered); set once, so a reload keeps what the page remembers
  await page.addInitScript(() => { if (!sessionStorage.getItem('e2e:seg')) { localStorage.setItem('ep:seg:weeks', 'week'); sessionStorage.setItem('e2e:seg', '1'); } });
  if (opts.loggedIn !== false) {
    await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  }
  await page.goto(opts.path ?? '/?tab=money'); // the old Money address opens Weeks
}

// a made-up settlement for last week (Nov 30 – Dec 6): T3 at a different rate, and a load the app does not have
const SETTLEMENT = {
  id: 'ST-1', statementDate: '2026-12-08', periodStart: '2026-11-30', periodEnd: '2026-12-06', checkDate: '2026-12-10', tariffPercent: 88,
  earningsUsd: 2200, deductionsUsd: 560, netPayUsd: 1640,
  loads: [
    { loadNo: 'T3', from: 'Dallas, TX', to: 'Atlanta, GA', pickupDate: '2026-12-02', grossUsd: 1500, emptyMiles: 0, paidUsd: 1320 },
    { loadNo: 'T9', from: 'Atlanta, GA', to: 'Dallas, TX', pickupDate: '2026-12-05', grossUsd: 1000, emptyMiles: 40, paidUsd: 880 },
  ],
  deductions: [
    { type: 'Insurance', description: 'Insurance', kind: 'insurance', usd: 100 },
    { type: 'Other', description: 'Prepass', kind: 'fee', usd: 5 },
    { type: 'Truck Mileage', description: 'Truck mileage', kind: 'mileage', usd: 30, ratePerMi: 0.1 },
    { type: 'Fuel', description: 'Fuel', kind: 'fuel', usd: 400 },
    { type: 'Toll', description: 'Toll', kind: 'toll', usd: 25 },
  ],
  fuel: [{ date: '2026-12-03', city: 'Columbus', state: 'OH', gallons: 100, retailUsd: 500, invoiceUsd: 400 }],
  tolls: [{ date: '2026-12-02', plaza: 'Somewhere - 1', usd: 25, loadNo: 'T3' }],
};

const fin = (page: Page) => page.locator('.ns-page[data-page="weeks"]');
const hero = (page: Page) => fin(page).locator('.wk-hero .wk-hero-value').first();
const stepLabel = (page: Page) => fin(page).locator('.wk-step-label');
const back = (page: Page) => fin(page).getByRole('button', { name: 'Weeks', exact: true }).last().click();
/** Week → the pay statement row → the statement's screen. */
async function openStatement(page: Page) {
  await fin(page).locator('button.wk-row[data-row="statement"]').click();
  const st = fin(page).locator('.ns-settlement').last();
  await expect(st).toBeVisible();
  return st;
}
/** Week → "Where the gross went" → the week's waterfall. */
async function openFlow(page: Page) {
  await fin(page).locator('.wk-flow-tile').click();
  const flow = fin(page).locator('.wk-flow .viz-wf').last();
  await expect(flow).toBeVisible();
  return flow;
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const over = await fin(page).evaluate((el) => [...el.querySelectorAll<HTMLElement>('.ns-row, .ns-hero, .ns-tile, .wk-hero, .wk-tile, .wk-ttile, .wk-row, .wk-card, .td-pill')].filter((n) => n.scrollWidth > n.clientWidth + 1).length);
  expect(over).toBe(0);
}
/** Weeks → a trip's screen (its tile on the Week, or its card on Trips). */
async function openTrip(page: Page, id: string) {
  await fin(page).locator(`.wk-ttile[data-trip="${id}"], .wk-card[data-trip="${id}"]`).first().click();
  const t = fin(page).locator(`.wk-trip[data-trip="${id}"]`);
  await expect(t).toBeVisible();
  return t;
}
/** Weeks → a trip → What did it cost me? (Money and fuel: the receipt and the tolls row, design C). */
const openMoney = async (page: Page, id: string) => openTripSub(await openTrip(page, id), 'money');
/** Back from Money and fuel, past the Trip screen, to the week. */
async function closeTrip(page: Page) { await page.goBack(); await page.goBack(); }
async function tapTargets(page: Page) {
  for (const b of await fin(page).locator('button:not([inert] button)').all()) {
    // a redraw can replace a button between the two reads: a detached one has no box and is skipped
    const box = (await b.isVisible()) ? await b.boundingBox() : null;
    if (box) expect(box.height).toBeGreaterThanOrEqual(43.5);
  }
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a settled week uses the statement over what was typed, lists the differences, and offers its costs for unsettled weeks', async ({ page }) => {
    await boot(page, { settlements: [SETTLEMENT] });
    // this week is not settled: the statement's $0.10 a truck mile on its 1,650 loaded miles ($165) comes off the
    // paycheck: $3,400 − 12 % − $500 of fuel bought − $165
    await expect(hero(page)).toHaveText('$2,327');
    await expect(fin(page)).not.toContainText('Settlement ST-1');
    await expect(fin(page).locator('.wk-row[data-row="statement"]')).toContainText('Not yet');
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    // the statement's net pay: no DEF, no maintenance or costs added by hand typed
    await expect(hero(page)).toHaveText('$1,640');
    await expect(fin(page).locator('.wk-hero .wk-hero-cap')).toContainText('Settled · statement ST-1');
    await expect(fin(page).locator('.wk-row[data-row="statement"]')).toContainText('$1,640');
    await noOverflow(page);
    await tapTargets(page);
    const st = await openStatement(page);
    await expect(st).toContainText('Settlement ST-1');
    await expect(st).toContainText('$1,640.00');
    await expect(st.locator('.ns-row', { hasText: 'Truck mileage' })).toContainText('300 mi at $0.10/mi · the loads here: 780 mi');
    await expect(st).toContainText('88% of $2,500 gross');
    await expect(st.locator('.ns-row', { hasText: 'T3 · Dallas, TX → Atlanta, GA' })).toContainText('same as typed');
    await expect(st.locator('.ns-row', { hasText: 'T9 · Atlanta, GA → Dallas, TX' })).toContainText('not in the app');
    await expect(st).toContainText('added Dec 3 (100 gal)');
    await noOverflow(page);
    await tapTargets(page);
    await expect(async () => { await st.getByRole('heading', { name: 'Statement vs what was typed' }).scrollIntoViewIfNeeded({ timeout: 1000 }); }).toPass();
    await page.screenshot({ path: 'tests/e2e/shots/finance-settlement-phone.png' });

    await st.getByRole('button', { name: /Everything on the statement/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Settlement ST-1' });
    await expect(dlg).toContainText('Somewhere - 1');
    await expect(dlg).toContainText('100.00 gal');
    await expect(dlg).toContainText('300 mi × $0.10/mi');
    await page.keyboard.press('Escape');

    await st.getByRole('button', { name: /Use as weekly costs for unsettled weeks/ }).click();
    if (await st.isVisible()) await back(page);
    await expect(hero(page)).toHaveText('$1,640'); // the settled week does not use the weekly costs

    // the trip's receipt shows the statement's figures: company as paid ($1,500 − $1,320), its tolls; no toll box
    const trip = await openMoney(page, 'T3');
    const receipt = trip.locator('.wk-receipt');
    await expect(receipt.locator('.viz-wf-row[data-id="cut"] .viz-wf-amt').first()).toHaveText('− $180');
    await expect(receipt.locator('.viz-wf-row[data-id="tolls"] .viz-wf-amt').first()).toHaveText('− $25');
    await expect(trip.getByRole('button', { name: /^Tolls on this load/ })).toHaveCount(0);
    await closeTrip(page);

    const costs = await openDataItem(page, 'Costs');
    await expect(costs).toContainText('Prepass');
    await expect(costs.locator('.ns-hero-value').first()).toHaveText('$105');
    await expect(costs.locator('.ns-row', { hasText: 'Truck mileage' })).toContainText('$0.10/mi');
  });

  test('the week shows the net of the story load, and its receipt adds up to the same number', async ({ page }) => {
    await boot(page);
    await expect(fin(page).getByRole('tab', { name: 'Week', exact: true })).toHaveAttribute('aria-selected', 'true');
    // the paycheck: $3,400 gross − 12 % − the $500 of fuel bought this week (Wednesday's fill-up)
    await expect(hero(page)).toHaveText('$2,492');
    await expect(fin(page).locator('.wk-hero .wk-hero-sub')).toContainText('from $3,400 gross');
    await expect(fin(page).locator('.wk-ttile')).toHaveCount(2);
    const card = fin(page).locator('.wk-ttile[data-trip="MADE-LOAD-1"]');
    await expect(card).toContainText('of $2,400');
    await expect(card.locator('.wk-ttile-earned')).toHaveText('$1,612');
    await expect(fin(page).locator('.wk-hero .ns-wait-chip')).toHaveCount(0); // nothing is left waiting
    await noOverflow(page);
    await tapTargets(page);
    await page.screenshot({ path: 'tests/e2e/shots/finance-week-phone.png' });

    // the trip's screen: gross − company − fuel − tolls = earned
    const trip = await openMoney(page, 'MADE-LOAD-1');
    const flow = trip.locator('.wk-receipt .viz-wf').first();
    await expect(flow.locator('.viz-wf-row[data-id="gross"] .viz-wf-amt')).toHaveText('$2,400');
    await expect(flow.locator('.viz-wf-row[data-id="cut"] .viz-wf-amt')).toHaveText('− $288');
    await expect(flow.locator('.viz-wf-row[data-id="fuel"] .viz-wf-amt')).toHaveText('− $500');
    await expect(flow.locator('.viz-wf-row[data-kind="total"] .viz-wf-amt')).toHaveText('$1,612');
    await page.screenshot({ path: 'tests/e2e/shots/finance-load-phone.png' });

    // tolls: the row → type → the receipt and the week follow
    await trip.getByRole('button', { name: /^Tolls on this load/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Tolls on this load' });
    await sheet.getByLabel('Tolls paid on this load ($)').fill('20');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(flow.locator('.viz-wf-row[data-kind="total"] .viz-wf-amt')).toHaveText('$1,592');
    await expect(trip.getByRole('button', { name: /^Tolls on this load/ })).toContainText('$20.00');
    await closeTrip(page);
    await expect(hero(page)).toHaveText('$2,472');
  });

  test('typed insurance changes the net; a custom weekly row and a one-off cost persist', async ({ page }) => {
    await boot(page);
    await expect(hero(page)).toHaveText('$2,492');
    const costs = await openDataItem(page, 'Costs');
    await costs.getByRole('button', { name: /Insurance/ }).click();
    await page.getByLabel('Dollars per week').fill('700');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(costs.locator('.ns-hero-value').first()).toHaveText('$700');
    await expect(costs).toContainText('$100 a day');
    await costs.getByRole('button', { name: 'Add a weekly cost' }).click();
    await page.getByLabel('Name').fill('ELD subscription');
    await page.getByLabel('Dollars per week').fill('35');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(costs.getByRole('button', { name: /ELD subscription/ })).toContainText('$35');
    await expect(costs.locator('.ns-hero-value').first()).toHaveText('$735');
    await page.screenshot({ path: 'tests/e2e/shots/finance-costs-phone.png' });

    // Wednesday: 3 of 7 days are counted: $2,492 − $735 × 3/7 = $2,177
    await page.goBack();
    await page.goBack();
    await expect(hero(page)).toHaveText('$2,177');

    // a one-off cost from the + button
    await fin(page).getByRole('button', { name: 'Add a cost' }).first().click();
    const add = page.getByRole('dialog', { name: 'Add a cost' });
    await add.getByLabel('Dollars').fill('82');
    await add.getByLabel('Note').fill('Tire repair');
    await add.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(hero(page)).toHaveText('$2,095');

    await page.reload();
    await expect(fin(page).getByRole('tab', { name: 'Week' })).toHaveAttribute('aria-selected', 'true');
    await expect(hero(page)).toHaveText('$2,095');
    const again = await openDataItem(page, 'Costs');
    await expect(again.getByRole('button', { name: /ELD subscription/ })).toBeVisible();
  });

  test('the week stepper reaches last week; Month lists months and opens its weeks', async ({ page }) => {
    await boot(page);
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    await expect(stepLabel(page)).toContainText('Last week');
    // the old load lies before the first fill-up: its fuel is an estimate (miles ÷ planning MPG × the first price)
    await expect(fin(page).locator('.wk-ttile[data-trip="T3"] .wk-ttile-earned')).toHaveText(/\$[\d,]+/);
    await expect(hero(page)).toHaveText('$864'); // $1,500 − 12 % − the $456 bought on Saturday
    await fin(page).getByRole('tab', { name: 'Month' }).click();
    const month = fin(page).locator('.wk-month', { hasText: 'December' });
    await expect(month).toHaveAttribute('aria-current', 'true');
    // $3,400 this week + 6/7 of last week's $1,500 (the week of Nov 30 is split by days)
    await expect(fin(page).locator('.wk-mhero')).toContainText('December so far');
    await expect(fin(page).locator('.wk-mhero')).toContainText('from $4,686 gross');
    // the calendar's net of this week opens it on the Week tab
    await fin(page).getByRole('button', { name: /^Week of 2026-12-07: \$2,492 net/ }).click();
    await expect(fin(page).getByRole('tab', { name: 'Week', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(stepLabel(page)).toContainText('This week');
    await expect(hero(page)).toHaveText('$2,492');
  });

  test('the waterfall (G2) adds up to the hero; the stepper and the Month calendar select the week', async ({ page }) => {
    await boot(page);
    const label = stepLabel(page);
    await expect(label).toContainText('This week');
    await expect(hero(page)).toHaveText('$2,492');
    const heroText = await hero(page).textContent();

    // every cost in dollars, and the printed rows add up to the printed net
    const flow = await openFlow(page);
    await expect(flow).toContainText('Company');
    await expect(flow.locator('.viz-wf-row[data-id="cut"] .viz-wf-amt')).toHaveText('− $408');
    // by the paycheck (docs/WEEKS_TRIPS_PLAN.md §4.7): the fuel bought this week, so the rows add up with no plug row
    await expect(flow.locator('.viz-wf-row[data-id="fuel"]')).toContainText('Fuel bought');
    await expect(flow.locator('.viz-wf-row[data-id="fuel"] .viz-wf-amt')).toHaveText('− $500');
    await expect(flow.locator('.viz-wf-row[data-kind="pending"]')).toHaveCount(0);
    // every row is reachable by keyboard, with its amount in its name
    await flow.locator('.viz-wf-row[data-id="cut"]').focus();
    await expect(flow.locator('.viz-tip')).toBeVisible();
    await expect(flow.locator('.viz-wf-row[data-id="cut"]')).toHaveAttribute('aria-label', /^Company: − \$408 · leaves \$/);
    const dollars = (t: string): number => (t.trim().startsWith('−') ? -1 : 1) * Number(t.replace(/[^0-9.]/g, ''));
    const amts = await flow.locator('.viz-wf-row:not([data-kind="total"]) .viz-wf-amt').allTextContents();
    for (const a of amts) expect(a).toMatch(/^[−+]? ?\$[\d,]+$/);
    const netText = await flow.locator('.viz-wf-row[data-kind="total"] .viz-wf-amt').textContent() ?? '';
    expect(netText).toMatch(/^-?\$[\d,]+$/);
    const net = dollars(netText);
    expect(amts.reduce((t, a) => t + dollars(a), 0)).toBe(net);
    expect(`$${net.toLocaleString('en-US')}`).toBe(heroText);
    await back(page);

    // the stepper: last week, then back to this week
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    await expect(label).toContainText('Last week');
    await expect(hero(page)).toHaveText('$864');
    await fin(page).getByRole('button', { name: 'Newer week' }).click();
    await expect(label).toContainText('This week');
    await expect(hero(page)).toHaveText('$2,492');
    await noOverflow(page);
    await tapTargets(page);

    // Month: the calendar's rows end on each week's net; the week of Nov 30 (mostly December) opens on the Week tab
    await fin(page).getByRole('tab', { name: 'Month' }).click();
    const lastWeek = fin(page).getByRole('button', { name: /^Week of 2026-11-30: \$864 net/ });
    await expect(lastWeek).toBeVisible();
    await expect(fin(page).locator('.wk-month', { hasText: 'December' })).toBeVisible(); // month rows stay beneath
    await tapTargets(page);
    await lastWeek.click();
    await expect(fin(page).getByRole('tab', { name: 'Week', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(label).toContainText('Last week');
    await expect(hero(page)).toHaveText('$864');
  });

  test('late in the week (Saturday) the current week is still "This week" (D1)', async ({ page }) => {
    await boot(page, { time: '2026-12-12T15:00:00Z' });
    const label = stepLabel(page);
    await expect(label).toContainText('This week');
    await expect(label).toContainText('Dec 7 – 13');
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    await expect(label).toContainText('Last week');
    await expect(label).toContainText('Nov 30 – Dec 6');
  });

  test('logged out: the Telegram login is on Weeks, and Data → Costs still opens', async ({ page }) => {
    await boot(page, { loggedIn: false });
    await expect(fin(page).getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
    await expect(fin(page).getByRole('button', { name: 'Refresh' })).toBeHidden();
    await fin(page).getByRole('tab', { name: 'Month' }).click();
    await expect(fin(page).getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
    const costs = await openDataItem(page, 'Costs'); // costs do not need a login
    await expect(costs.getByRole('button', { name: /Insurance/ })).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`axe-clean: week, trip, tolls sheet, costs (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await boot(page);
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      const check = async () => {
        await settled(page);
        const r = await new AxeBuilder({ page }).include('.ns-page[data-page="weeks"], .ns-sheet-root').analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      };
      await expect(hero(page)).toHaveText('$2,492');
      await check();
      const main = await openTrip(page, 'MADE-LOAD-1');
      await page.waitForTimeout(350);
      await check();
      const trip = await openTripSub(main, 'money');
      await page.waitForTimeout(350);
      await check();
      await trip.getByRole('button', { name: /^Tolls on this load/ }).click();
      await page.waitForTimeout(350);
      await check();
      await page.keyboard.press('Escape');
      await closeTrip(page);
      await openDataItem(page, 'Costs');
      await page.waitForTimeout(350);
      await check();
      await tapTargets(page);
      await noOverflow(page);
    });
  }
});

test.describe('iPad', () => {
  test.use({ viewport: { width: 1194, height: 834 }, hasTouch: true });
  test.skip(({ isMobile }) => isMobile, 'iPad checks run once, in the desktop project with an iPad viewport');

  test('the week in two columns; the same net as the phone; a trip\'s receipt', async ({ page }) => {
    await boot(page);
    await expect(hero(page)).toHaveText('$2,492');
    // two columns: the net and its tiles on the left, the week's trips and money on the right
    await expect(fin(page).locator('.wk-cols2.is-wide')).toBeVisible();
    const [l, r] = [(await hero(page).boundingBox())!, (await fin(page).locator('.wk-ttiles').boundingBox())!];
    expect(l.x + l.width).toBeLessThanOrEqual(r.x); // the trips sit beside the net
    expect(r.y).toBeLessThan(l.y + l.height + 200);
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    await expect(hero(page)).toHaveText('$864');
    await fin(page).getByRole('button', { name: 'Newer week' }).click();
    await expect(hero(page)).toHaveText('$2,492');
    const trip = await openMoney(page, 'MADE-LOAD-1');
    await expect(trip.locator('.wk-receipt .viz-wf-row[data-kind="total"] .viz-wf-amt').first()).toHaveText('$1,612');
    await noOverflow(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'tests/e2e/shots/finance-load-ipad.png' });
    await closeTrip(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'tests/e2e/shots/finance-week-ipad.png' });
  });

  test('late in the week (Saturday) the stepper still says "This week" (D1)', async ({ page }) => {
    await boot(page, { time: '2026-12-12T15:00:00Z' });
    const label = stepLabel(page);
    await expect(label).toContainText('This week');
    await expect(label).toContainText('Dec 7 – 13');
  });
});
