import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { gotoAddress, mockGeocodeAndRoute, mockMapNetwork, goTab } from './helpers';

// Finance page: the week, the load sheet, the costs. "Now" is Wed 2026-12-09 10:00 in New York; the week is Dec 7 – 13.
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
  if (opts.loggedIn !== false) {
    await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  }
  await gotoAddress(page, opts.path ?? '/?tab=money');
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
  fuel: [{ date: '2026-12-03', city: 'Hubbard', state: 'OH', gallons: 100, retailUsd: 500, invoiceUsd: 400 }],
  tolls: [{ date: '2026-12-02', plaza: 'Somewhere - 1', usd: 25, loadNo: 'T3' }],
};

const fin = (page: Page) => page.locator('.ns-page[data-page="money"]');
const hero = (page: Page) => fin(page).locator('.ns-hero-value').first();

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const over = await fin(page).evaluate((el) => [...el.querySelectorAll<HTMLElement>('.ns-row, .ns-hero, .ns-tile')].filter((n) => n.scrollWidth > n.clientWidth + 1).length);
  expect(over).toBe(0);
}
async function tapTargets(page: Page) {
  for (const b of await fin(page).locator('button').all()) {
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
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    // the statement's net pay: no DEF, no maintenance or costs added by hand typed
    await expect(hero(page)).toHaveText('$1,640');
    const st = fin(page).locator('.ns-settlement');
    await expect(st).toContainText('Settlement ST-1');
    await expect(st).toContainText('$1,640.00');
    await expect(st.locator('.ns-row', { hasText: 'Truck mileage' })).toContainText('300 mi at $0.10/mi · the loads here: 780 mi');
    await expect(st).toContainText('88% of $2,500 gross');
    await expect(st.locator('.ns-row', { hasText: 'T3 · Dallas, TX → Atlanta, GA' })).toContainText('same as typed');
    await expect(st.locator('.ns-row', { hasText: 'T9 · Atlanta, GA → Dallas, TX' })).toContainText('not in the app');
    await expect(st).toContainText('added Dec 3 (100 gal)');
    await noOverflow(page);
    await tapTargets(page);
    // the page redraws on its clock tick: a heading replaced mid-scroll is found again
    await expect(async () => { await st.getByRole('heading', { name: 'Statement vs what was typed' }).scrollIntoViewIfNeeded({ timeout: 1000 }); }).toPass();
    await page.screenshot({ path: 'tests/e2e/shots/finance-settlement-phone.png' });

    // the load sheet shows the statement's figures
    await fin(page).getByRole('button', { name: /Dallas, TX → Atlanta, GA/ }).first().click();
    await fin(page).getByRole('button', { name: 'Receipt' }).click();
    const sheet = page.getByRole('dialog', { name: /Dallas/ });
    await expect(sheet).toContainText('settlement ST-1');
    await expect(sheet).toContainText('− $180.00'); // company as paid: $1,500 − $1,320
    await expect(sheet).toContainText('from the fill-ups'); // its fuel is its share of the fill-ups, not of the statement's fuel
    await expect(sheet).toContainText('− $25.00'); // tolls from the statement
    await page.keyboard.press('Escape');

    await st.getByRole('button', { name: /Everything on the statement/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Settlement ST-1' });
    await expect(dlg).toContainText('Somewhere - 1');
    await expect(dlg).toContainText('100.00 gal');
    await expect(dlg).toContainText('300 mi × $0.10/mi');
    await page.keyboard.press('Escape');

    await st.getByRole('button', { name: /Use as weekly costs for unsettled weeks/ }).click();
    await expect(hero(page)).toHaveText('$1,640'); // the settled week does not use the weekly costs
    await fin(page).getByRole('tab', { name: 'Costs' }).click();
    await expect(fin(page)).toContainText('Prepass');
    await expect(fin(page).locator('.ns-hero-value').first()).toHaveText('$105');
    await expect(fin(page).locator('.ns-row', { hasText: 'Truck mileage' })).toContainText('$0.10/mi');
  });

  test('the week shows the net of the story load, and the load sheet adds up to the same number', async ({ page }) => {
    await boot(page);
    await expect(fin(page).getByRole('heading', { name: 'Money', level: 1 })).toBeVisible();
    // the paycheck: $3,400 gross − 12 % − the $500 of fuel bought this week (Wednesday's fill-up)
    await expect(hero(page)).toHaveText('$2,492');
    await expect(fin(page)).toContainText('from $3,400 gross · 2 loads');
    const row = fin(page).getByRole('button', { name: /Jersey City, NJ → Oak Creek, WI/ });
    await expect(row).toContainText('$2,400');
    await expect(row).toContainText('net $1,612');
    // the booked load's net stands on its fuel plan once its estimate is priced; nothing is left waiting
    await expect(fin(page).getByRole('button', { name: /Dallas, TX → Atlanta, GA/ })).toContainText(/net \$[\d,]+/);
    await expect(fin(page).locator('.ns-hero .ns-wait-chip')).toHaveCount(0);
    await noOverflow(page);
    await tapTargets(page);
    await page.screenshot({ path: 'tests/e2e/shots/finance-week-phone.png' });

    // the load opens in place; its Receipt button opens the sheet
    await row.click();
    await fin(page).getByRole('button', { name: 'Receipt' }).click();
    const dlg = page.getByRole('dialog', { name: /Jersey City/ });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('$2,400.00');
    await expect(dlg).toContainText('− $288.00');
    await expect(dlg).toContainText('− $500.00');
    await expect(dlg).toContainText('$1,612.00');
    await expect(dlg).toContainText('Net per mile');
    await page.screenshot({ path: 'tests/e2e/shots/finance-load-phone.png' });

    // tolls: Add › → type → the receipt, the row and the hero follow
    await dlg.getByRole('button', { name: /Tolls/ }).click();
    await dlg.getByLabel('Tolls paid on this load ($)').fill('20');
    await dlg.getByRole('button', { name: 'Save' }).click();
    await expect(dlg).toContainText('$1,592.00');
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect(hero(page)).toHaveText('$2,472');

    // the open load says the same (it stayed open under the sheet)
    const card = fin(page).getByRole('article', { name: /Jersey City, NJ to Oak Creek, WI/ });
    await expect(card.locator('.load-net')).toHaveText('net $1,592');
    await expect(card.locator('.stat-box.is-after')).toContainText('$1,592');
  });

  test('typed insurance changes the net; a custom weekly row and a one-off cost persist', async ({ page }) => {
    await boot(page);
    await expect(hero(page)).toHaveText('$2,492');
    await fin(page).getByRole('tab', { name: 'Costs' }).click();
    await fin(page).getByRole('button', { name: /Insurance/ }).click();
    await page.getByLabel('Dollars per week').fill('700');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(fin(page).locator('.ns-hero-value').first()).toHaveText('$700');
    await expect(fin(page)).toContainText('$100 a day');
    await fin(page).getByRole('button', { name: 'Add a weekly cost' }).click();
    await page.getByLabel('Name').fill('ELD subscription');
    await page.getByLabel('Dollars per week').fill('35');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(fin(page).getByRole('button', { name: /ELD subscription/ })).toContainText('$35');
    await expect(fin(page).locator('.ns-hero-value').first()).toHaveText('$735');
    await page.screenshot({ path: 'tests/e2e/shots/finance-costs-phone.png' });

    // Wednesday: 3 of 7 days are counted: $2,492 − $735 × 3/7 = $2,177
    await fin(page).getByRole('tab', { name: 'Week' }).click();
    await expect(hero(page)).toHaveText('$2,177');

    // a one-off cost from the + button
    await fin(page).getByRole('button', { name: 'Add a cost' }).click();
    await page.getByLabel('What was it').fill('Tire repair');
    await page.getByLabel('Amount ($)').fill('82');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(hero(page)).toHaveText('$2,095');

    await page.reload();
    await goTab(page, 'money'); // a reload of ?tab=money opens Weeks now (Part 6)
    await expect(fin(page).getByRole('tab', { name: 'Week' })).toHaveAttribute('aria-selected', 'true');
    await expect(hero(page)).toHaveText('$2,095');
    await fin(page).getByRole('tab', { name: 'Costs' }).click();
    await expect(fin(page).getByRole('button', { name: /ELD subscription/ })).toBeVisible();
  });

  test('the week stepper reaches last week; Month lists months and opens its weeks', async ({ page }) => {
    await boot(page);
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    await expect(fin(page)).toContainText('Last week');
    // the old load lies before the first fill-up: its fuel is an estimate (miles ÷ planning MPG × the first price)
    await expect(fin(page).getByRole('button', { name: /Dallas, TX → Atlanta, GA/ })).toContainText(/net \$[\d,]+/);
    await expect(hero(page)).toHaveText('$864'); // $1,500 − 12 % − the $456 bought on Saturday
    await fin(page).getByRole('tab', { name: 'Month' }).click();
    const month = fin(page).locator('.ns-months').getByRole('button', { name: /December 2026/ });
    // $3,400 this week + 6/7 of last week's $1,500 (the week of Nov 30 is split by days)
    await expect(month).toContainText('$4,686 gross');
    await month.click();
    const layer = fin(page).locator('.ns-layer');
    await expect(layer.getByRole('heading', { name: 'December 2026' })).toBeVisible();
    await layer.getByRole('button', { name: /This week/ }).click();
    await expect(fin(page).getByRole('tab', { name: 'Week' })).toHaveAttribute('aria-selected', 'true');
    await expect(hero(page)).toHaveText('$2,492');
  });

  test('net by week (G1): tapping a column or an arrow key selects the week; the waterfall (G2) adds up to the hero', async ({ page }) => {
    await boot(page);
    const chart = fin(page).getByRole('group', { name: 'Net profit by week' });
    const label = fin(page).locator('.ns-stepper-label');
    await expect(chart.locator('.viz-col[aria-current="true"]')).toHaveAttribute('aria-label', 'This week · Dec 7 – 13: $2,492');
    await expect(hero(page)).toHaveText('$2,492');

    // every cost in dollars, and the printed rows add up to the printed net
    const flow = fin(page).locator('.viz-wf');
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
    // every row prints a number: "pending" or "—" would sum as 0 and hide a gap
    for (const a of amts) expect(a).toMatch(/^[−+]? ?\$[\d,]+$/);
    const netText = await flow.locator('.viz-wf-row[data-kind="total"] .viz-wf-amt').textContent() ?? '';
    expect(netText).toMatch(/^-?\$[\d,]+$/);
    const net = dollars(netText);
    expect(amts.reduce((t, a) => t + dollars(a), 0)).toBe(net);
    expect(`$${net.toLocaleString('en-US')}`).toBe(await hero(page).textContent());
    await expect(fin(page).locator('.ns-bar-stack, .ns-legend')).toHaveCount(0); // the stacked bar and its legend are gone

    // tap last week's column
    await chart.getByRole('button', { name: /^Last week/ }).click();
    await expect(label).toContainText('Last week');
    await expect(hero(page)).toHaveText('$864');
    await expect(chart.locator('.viz-col[aria-current="true"]')).toHaveAttribute('aria-label', /^Last week · Nov 30 – Dec 6/);
    // the arrow key moves the selection, and focus stays on the chart
    await page.keyboard.press('ArrowRight');
    await expect(label).toContainText('This week');
    await expect(hero(page)).toHaveText('$2,492');
    await expect(chart.locator('.viz-col[aria-current="true"]')).toBeFocused();
    await noOverflow(page);
    await tapTargets(page);
    // read every width in one step: a background redraw (estimates arriving) may replace the columns between two reads
    const widths = await chart.getByRole('button').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().width));
    expect(widths.length).toBeGreaterThan(0);
    for (const w of widths) expect(w).toBeGreaterThanOrEqual(43.5);

    // Month: the weeks under their months; a column opens its week
    await fin(page).getByRole('tab', { name: 'Month' }).click();
    const byMonth = fin(page).getByRole('group', { name: 'Net profit by week, by month' });
    await expect(byMonth.getByRole('button')).toHaveCount(3); // Nov 30 – Dec 6 in November (1 day) and December (6 days), Dec 7 – 13
    await expect(fin(page).locator('.ns-months').getByRole('button', { name: /December 2026/ })).toBeVisible(); // month rows stay beneath
    await byMonth.getByRole('button', { name: /^November 2026/ }).click();
    await expect(fin(page).getByRole('tab', { name: 'Week' })).toHaveAttribute('aria-selected', 'true');
    await expect(label).toContainText('Last week');
  });

  test('rate per mile (G3): one dot per load against the break-even, on the week and on a month', async ({ page }) => {
    await boot(page);
    const strip = fin(page).locator('.viz-dots');
    await expect(strip).toContainText('Rate per mile');
    await expect(strip.locator('.viz-ref-key')).toContainText(/Break-even \$\d+\.\d\d/);
    // after the 12 % cut, per loaded mile: $2,112 / 870 mi and $880 / 780 mi
    const dots = strip.getByRole('listitem');
    await expect(dots).toHaveCount(2);
    await expect(dots.nth(0)).toHaveAttribute('aria-label', /: \$2\.43, /);
    // no typed costs here, so the break-even is the week's costs but the cut over its loaded miles: the $500 of fuel
    // bought over 1,650 mi; both are over it
    await expect(strip.locator('.viz-ref-key')).toHaveText('Break-even $0.30');
    await expect(dots.nth(1)).toHaveAttribute('aria-label', /: \$1\.13, \$0\.83 over break-even$/);
    await expect(strip.locator('[data-under="true"]')).toHaveCount(0);
    for (const w of await dots.evaluateAll((ds) => ds.map((d) => d.getBoundingClientRect().width))) expect(w).toBeGreaterThanOrEqual(43.5);
    await dots.nth(1).focus();
    await expect(strip.locator('.viz-tip')).toBeVisible();
    await dots.nth(1).blur();
    // touch (B6): a tap on the plot shows the nearest dot's tooltip and keeps it after the finger lifts; a tap elsewhere hides it
    const plot = strip.locator('.viz-dots-plot');
    const box = (await dots.nth(1).boundingBox())!;
    await plot.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: box.x + box.width / 2 + 3, clientY: box.y + box.height / 2, bubbles: true });
    await plot.dispatchEvent('pointerleave', { pointerType: 'touch' });
    await expect(strip.locator('.viz-tip')).toBeVisible();
    await expect(strip.locator('.viz-tip')).toHaveText((await dots.nth(1).getAttribute('aria-label'))!);
    await fin(page).locator('.ns-hero').first().dispatchEvent('pointerdown', { pointerType: 'touch', bubbles: true });
    await expect(strip.locator('.viz-tip')).toBeHidden();
    await noOverflow(page);
    await page.mouse.move(0, 0);
    await strip.screenshot({ path: 'tests/e2e/shots/finance-rate-phone.png' });

    // last week has one load: a sentence, not a plot
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    await expect(fin(page).locator('.viz-dots .viz-empty')).toHaveText('Two loads this week are needed to compare their rates.');

    // a month: the loads of the weeks counted in it (both weeks have their Thursday in December)
    await fin(page).getByRole('tab', { name: 'Month' }).click();
    await fin(page).locator('.ns-months').getByRole('button', { name: /December 2026/ }).click();
    const layer = fin(page).locator('.ns-layer');
    await expect(layer.locator('.viz-dots').getByRole('listitem')).toHaveCount(3);
    await expect(layer.locator('.viz-dots').getByRole('listitem').first()).toHaveAttribute('aria-label', /: \$1\.69, /);
  });

  test('late in the week (Saturday) the current week is still "This week" (D1)', async ({ page }) => {
    await boot(page, { time: '2026-12-12T15:00:00Z' });
    const label = fin(page).locator('.ns-stepper-label');
    await expect(label).toContainText('This week');
    await expect(label).toContainText('Dec 7 – 13');
    await fin(page).getByRole('button', { name: 'Older week' }).click();
    await expect(label).toContainText('Last week');
    await expect(label).toContainText('Nov 30 – Dec 6');
  });

  test('logged out: the Telegram login is here, and Costs still open', async ({ page }) => {
    await boot(page, { loggedIn: false });
    await expect(fin(page).getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
    await expect(fin(page).getByRole('button', { name: 'Refresh' })).toBeHidden();
    await fin(page).getByRole('tab', { name: 'Month' }).click();
    await expect(fin(page).getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
    await fin(page).getByRole('tab', { name: 'Costs' }).click(); // costs do not need a login
    await expect(fin(page).getByRole('button', { name: /Insurance/ })).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`axe-clean: week, load sheet, costs (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await boot(page);
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      const check = async () => {
        const r = await new AxeBuilder({ page }).include('.ns-page[data-page="money"], .ns-sheet-root').analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      };
      await expect(hero(page)).toHaveText('$2,492');
      await check();
      await fin(page).getByRole('button', { name: /Jersey City/ }).click();
      await page.waitForTimeout(350);
      await check();
      await page.keyboard.press('Escape');
      await fin(page).getByRole('tab', { name: 'Costs' }).click();
      await check();
      await tapTargets(page);
      await noOverflow(page);
    });
  }
});

test.describe('iPad', () => {
  test.use({ viewport: { width: 1194, height: 834 }, hasTouch: true });
  test.skip(({ isMobile }) => isMobile, 'iPad checks run once, in the desktop project with an iPad viewport');

  test('weeks on the left, the week on the right; the same net as the phone', async ({ page }) => {
    await boot(page);
    const list = fin(page).getByRole('group', { name: 'Weeks' });
    await expect(list).toBeVisible();
    await expect(hero(page)).toHaveText('$2,492');
    const [a, b] = [(await list.boundingBox())!, (await hero(page).boundingBox())!];
    expect(b.x).toBeGreaterThan(a.x + a.width - 1); // side by side
    await expect(list.getByRole('button', { name: /This week/ })).toContainText('$2,492');
    // the net-by-week chart sits above the week, in the detail pane
    const chart = fin(page).locator('.ns-split-detail').getByRole('group', { name: 'Net profit by week' });
    const c = (await chart.boundingBox())!;
    expect(c.y + c.height).toBeLessThan(b.y);
    expect(c.x).toBeGreaterThan(a.x + a.width - 1);
    await list.getByRole('button', { name: /Last week/ }).click();
    await expect(fin(page).locator('.ns-hero-value').first()).toHaveText('$864');
    await list.getByRole('button', { name: /This week/ }).click();
    await fin(page).getByRole('button', { name: /Jersey City/ }).click();
    await fin(page).getByRole('button', { name: 'Receipt' }).click();
    const dlg = page.getByRole('dialog', { name: /Jersey City/ });
    await expect(dlg).toContainText('$1,612.00');
    const box = (await dlg.boundingBox())!;
    expect(box.x).toBeGreaterThan(100); // centred, not a bottom sheet
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'tests/e2e/shots/finance-load-ipad.png' });
    await page.keyboard.press('Escape');
    await noOverflow(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'tests/e2e/shots/finance-week-ipad.png' });
  });

  test('late in the week (Saturday) the week list still says "This week" (D1)', async ({ page }) => {
    await boot(page, { time: '2026-12-12T15:00:00Z' });
    const list = fin(page).getByRole('group', { name: 'Weeks' });
    await expect(list.getByRole('button', { name: /This week/ })).toContainText('Dec 7 – 13');
    await expect(list.getByRole('button', { name: /Last week/ })).toContainText('Nov 30 – Dec 6');
    await expect(list.getByRole('button', { name: /2 weeks ago/ })).toHaveCount(0);
  });
});
