import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { backToTrip, mockGeocodeAndRoute, mockMapNetwork, openTripSub, settled } from './helpers';
import { buildFacts } from '../unit/work/factsKit';
import { anchorsOf, momentTimes } from '../../src/work/anchors';
import type { Load } from '../../src/loads/api';

// The Weeks page (docs/WEEKS_TRIPS_PLAN.md §6, Part 6). Everything is made up. "Now" is Wed 2026-12-09 10:00 in New
// York; this week is Dec 7 – 13, last week Nov 30 – Dec 6.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'Example Broker', weight: null, equipment: null, commodity: null, text: 'Load# x', addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z' };
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '100 TEST RD JERSEY CITY, NJ 07097';
const OC = '500 E SAMPLE AVE OAK CREEK, WI 53154';
const DAL = '10 MAIN ST DALLAS, TX 75201';
const ATL = '500 PEACHTREE ST ATLANTA, GA 30303';
// this week: one load on the road, one booked for Friday; last week: one closed load
const LIVE = { ...base, id: 'W1', loadNo: 'W1', rate: 2400, pickup: stopOf('12-08-2026 08:00', JC, '07097'), delivery: stopOf('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 40, loaded: 870, total: 910 } };
const NEXT = { ...base, id: 'W2', loadNo: 'W2', rate: 1000, pickup: stopOf('12-11-2026', DAL, '75201'), delivery: stopOf('12-12-2026', ATL, '30303'), miles: { deadhead: 30, loaded: 780, total: 810 } };
const LAST = { ...base, id: 'W3', loadNo: 'W3', rate: 1500, pickup: stopOf('12-02-2026 08:00', DAL, '75201'), delivery: stopOf('12-03-2026 09:00', ATL, '30303'), miles: { deadhead: 20, loaded: 780, total: 800 } };
const FUELUPS = [
  { id: 'F1', when: '2026-11-30T12:00', tz: 'America/New_York', gallons: 110, pricePerGal: 3.8, totalUsd: 418, whenIsNow: false, location: { label: 'Somewhere, PA' }, addedAt: '2026-11-30T17:00:00Z' },
  { id: 'F2', when: '2026-12-05T12:00', tz: 'America/New_York', gallons: 120, pricePerGal: 3.8, totalUsd: 456, whenIsNow: false, location: { label: 'Somewhere, GA' }, addedAt: '2026-12-05T17:00:00Z' },
  { id: 'F3', when: '2026-12-09T09:00', tz: 'America/New_York', gallons: 130, pricePerGal: 3.85, totalUsd: 500.5, whenIsNow: false, location: { label: 'Somewhere, OH' }, addedAt: '2026-12-09T14:00:00Z' },
];

// Part 8: two made-up days of the Trip Logger on W1 (Dec 8–9), stored as day facts before the app opens: at the
// shipper, a drive west, a night's rest, a drive, a fuel stop, the drive on to now.
const FACTS = buildFacts({
  device: 'E2E-PHONE', start: '2026-12-08T12:00:00Z', lng: -74.07, lat: 40.7, zones: [['2026-12-08T00:00:00Z', 'America/New_York']],
  legs: [
    { stand: true, until: '2026-12-08T15:00:00Z' },
    { drive: -80, until: '2026-12-08T21:00:00Z' },
    { stand: true, until: '2026-12-09T07:00:00Z', engine: [['on', '2026-12-08T23:00:00Z'], ['off', '2026-12-09T07:00:00Z']] },
    { drive: -82.5, until: '2026-12-09T11:00:00Z' },
    { stand: true, until: '2026-12-09T11:40:00Z' },
    { drive: -83.5, until: '2026-12-09T15:00:00Z' },
  ],
});

// view: the Weeks view remembered on the device (the page opens on Trips, its first tab, when none is)
async function boot(page: Page, path = '/?tab=weeks', o: { facts?: boolean | typeof FACTS; loads?: () => unknown[]; view?: 'trips' | 'week' | 'month' | null } = {}) {
  await page.clock.setFixedTime(new Date('2026-12-09T15:00:00Z'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    // the bot lists no raw days: the pipeline keeps the facts it finds on the device
    if (new URL(r.request().url()).pathname.endsWith('/trip/days')) return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ tz: 'America/New_York', devices: [], days: [] }) });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: o.loads ? o.loads() : [LAST, NEXT, LIVE], fuelups: FUELUPS }) });
  });
  if (o.facts) {
    await page.addInitScript((facts) => {
      const open = indexedDB.open('ep-trip', 2);
      open.onupgradeneeded = () => { for (const n of ['days', 'summaries', 'facts']) if (!open.result.objectStoreNames.contains(n)) open.result.createObjectStore(n); };
      open.onsuccess = () => {
        const tx = open.result.transaction('facts', 'readwrite');
        for (const f of facts) tx.objectStore('facts').put(f, `facts:${f.deviceId}:${f.date}`);
        tx.oncomplete = () => open.result.close();
      };
    }, o.facts === true ? FACTS : o.facts);
  }
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:safety-ack', '1');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
  });
  const view = o.view === undefined ? 'week' : o.view;
  if (view) await page.addInitScript((v) => { if (!sessionStorage.getItem('e2e:seg')) { localStorage.setItem('ep:seg:weeks', v); sessionStorage.setItem('e2e:seg', '1'); } }, view);
  await page.goto(path);
}
const weeks = (page: Page) => page.locator('.ns-page[data-page="weeks"]');
const hero = (page: Page) => weeks(page).locator('.wk-hero .wk-hero-value');
const stepLabel = (page: Page) => weeks(page).locator('.wk-step-label strong');
const back = (page: Page) => weeks(page).getByRole('button', { name: 'Weeks', exact: true }).last().click();
/** The net at the foot of "Where the gross went" (the gross tile opens it). */
async function wfNet(page: Page): Promise<string> {
  await weeks(page).locator('.wk-flow-tile').click();
  const v = await weeks(page).locator('.wk-flow .viz-wf-row[data-id="net"] .viz-wf-amt').last().innerText();
  await back(page);
  return v;
}
/** The week by the work's last row (the Between loads tile opens it). */
async function workNet(page: Page): Promise<string> {
  await weeks(page).locator('.wk-tile[data-tile="between"]').click();
  const v = await weeks(page).locator('.wk-work .ns-row').last().locator('.ns-row-v1').innerText();
  await back(page);
  return v;
}
const setTheme = (page: Page, theme: 'light' | 'dark') => page.evaluate((t) => { document.documentElement.dataset.theme = t; window.dispatchEvent(new Event('ep:theme')); }, theme);

async function noOverflow(page: Page, scope = weeks(page)) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const over = await scope.evaluate((el) => [...el.querySelectorAll<HTMLElement>('.ns-row, .ns-hero, .ns-tile, .wk-card, .wk-gap, .wk-tile, .wk-ttile, .wk-hero, .wk-mark, .wk-cal, .wk-month, .td-pill')].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent?.slice(0, 60)));
  expect(over).toEqual([]);
  // the top row: tabs, $ | UZS, Full screen and Settings all inside the screen
  const out = await scope.evaluate((root) => [...root.querySelectorAll<HTMLElement>('.wk-top button')].filter((b) => b.offsetParent && (b.getBoundingClientRect().right > window.innerWidth + 0.5 || b.getBoundingClientRect().left < -0.5)).map((b) => b.getAttribute('aria-label') ?? b.textContent));
  expect(out).toEqual([]);
}
async function tapTargets(page: Page, scope = weeks(page)) {
  for (const b of await scope.locator('button, a[href]').all()) {
    const box = (await b.isVisible()) ? await b.boundingBox() : null;
    // a redraw (the live clock) can replace a button between the reads: a detached one is skipped
    if (box && box.width > 0) expect(box.height, await b.textContent({ timeout: 1000 }).catch(() => '') ?? '').toBeGreaterThanOrEqual(43.5);
  }
}
async function axe(page: Page) {
  // the collapsing title fades in over .15 s: check the colours once it has settled
  // (only finite ones: the live chip pulses for ever)
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => undefined))));
  await settled(page);
  const r = await new AxeBuilder({ page }).include('.ns-page[data-page="weeks"]').exclude('[data-collapsed="false"] > .ns-topbar-title').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

const VIEWPORTS = [
  { name: 'S26', viewport: { width: 360, height: 780 } },
  { name: 'iPhone17Pro', viewport: { width: 402, height: 874 } },
  { name: 'iPad13', viewport: { width: 1032, height: 1376 } },
  { name: 'iPad13-landscape', viewport: { width: 1376, height: 1032 } },
] as const;

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    test.use({ viewport: vp.viewport });
    // each size once: in the desktop project (the phone project would repeat it at the same size)
    test.skip(({ isMobile }) => isMobile, 'runs once, in the desktop project, at each size');

    test('the week\'s net is the waterfall\'s and the work view\'s; a trip card\'s figures are the Trip screen\'s', async ({ page }) => {
      await boot(page);
      await expect(stepLabel(page)).toHaveText('This week');
      const net = await hero(page).innerText();
      expect(net).toMatch(/^\$[\d,]+$/);
      expect(await wfNet(page)).toBe(net);
      // last week: every trip has a net, so the week by the work is shown and ends on the same net (I8)
      await weeks(page).getByRole('button', { name: 'Older week' }).click();
      await expect(stepLabel(page)).toHaveText('Last week');
      const lastNet = await hero(page).innerText();
      expect(await wfNet(page)).toBe(lastNet);
      expect(await workNet(page)).toBe(lastNet);
      await noOverflow(page);
      await tapTargets(page);
      // the week's trip tile shows what the trip earned
      const tileEarned = await weeks(page).locator('.wk-ttile[data-trip="W3"] .wk-ttile-earned').innerText();

      // the card of last week's trip on the Trips timeline, then its screen
      await weeks(page).getByRole('tab', { name: 'Trips' }).click();
      const card = weeks(page).locator('.wk-card[data-trip="W3"]');
      const earned = await card.locator('.wk-card-earned').innerText();
      expect(tileEarned).toBe(earned);
      const line2 = await card.locator('.wk-card-l2').innerText();
      await card.click();
      const trip = weeks(page).locator('.wk-trip[data-trip="W3"]');
      // design C: four answers; the earned and the time are the card's
      await expect(trip.locator('[data-ans="made"] .wk-ans-value')).toHaveText(earned);
      await expect(trip.locator('[data-ans="made"] .wk-ans-sub')).toContainText(/^from \$[\d,]+ gross/);
      const took = await trip.locator('[data-ans="time"] .wk-ans-value').innerText();
      expect(line2).toContain(took);
      expect(line2).toContain('780 mi'); // the load's miles, before the truck route's 724 (owner, 2026-12-13)
      await expect(weeks(page).locator('.ns-layer-title').last()).toHaveText('Dallas → Atlanta');
      await expect(weeks(page).locator('.ns-layer-sub').last()).toHaveText('Dec 2 – 3 · 780 mi · Closed');
      await expect(trip.locator('[data-ans="went"] .wk-went-box')).toHaveCount(5);
      await expect.poll(() => page.evaluate(() => location.search)).toContain('trip=W3');
      await noOverflow(page, trip);
      await tapTargets(page, trip);
      await axe(page);
      await page.screenshot({ path: `tests/e2e/shots/weeks-trip-${vp.name}.png` });
      // What did it cost me opens Money and fuel: the receipt ends on the same earned
      await trip.locator('[data-ans="cost"]').click();
      const money = weeks(page).locator('.wk-trip-sub[data-trip="W3"][data-sub="money"]');
      await expect(money.locator('.viz-wf-row[data-id="net"]').first().locator('.viz-wf-amt')).toHaveText(earned.replace('≈ ', ''));
      await weeks(page).getByRole('button', { name: 'Trip', exact: true }).last().click();
      await trip.getByRole('button', { name: /^The load/ }).click();
      await expect(weeks(page).locator('.wk-trip-sub[data-sub="load"] .ns-row', { hasText: 'Loaded miles' })).toContainText('780 mi · the load');
    });

    test('a cost added for last Tuesday lands in last week and lowers its net by that amount', async ({ page }) => {
      await boot(page);
      await weeks(page).getByRole('button', { name: 'Older week' }).click();
      const before = Number((await hero(page).innerText()).replace(/[$,]/g, ''));
      const thisWeek = async () => { await weeks(page).getByRole('button', { name: 'Newer week' }).click(); const v = await hero(page).innerText(); await weeks(page).getByRole('button', { name: 'Older week' }).click(); return v; };
      const thisBefore = await thisWeek();
      await weeks(page).getByRole('button', { name: 'Newer week' }).click();
      await expect(stepLabel(page)).toHaveText('This week');
      await page.getByRole('button', { name: 'Add a cost' }).first().click();
      const sheet = page.getByRole('dialog', { name: 'Add a cost' });
      await sheet.getByLabel('Date').fill('2026-12-01');
      await sheet.getByRole('button', { name: 'Scale' }).click();
      await expect(sheet.getByRole('button', { name: 'Scale' })).toHaveAttribute('aria-pressed', 'true');
      await sheet.getByLabel('Dollars').fill('25');
      await sheet.getByLabel('Note').fill('CAT scale');
      await tapTargets(page, sheet);
      await sheet.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(sheet).toBeHidden();
      // the page shows the week of the cost's date
      await expect(stepLabel(page)).toHaveText('Last week');
      await expect(hero(page)).toHaveText(`$${(before - 25).toLocaleString('en-US')}`);
      expect(await wfNet(page)).toBe(`$${(before - 25).toLocaleString('en-US')}`);
      await expect(weeks(page).locator('.wk-row[data-row="costs"]')).toContainText('−$25');
      expect(await thisWeek()).toBe(thisBefore);
      // tap to change it, then delete it: the net is back
      await weeks(page).locator('.wk-row[data-row="costs"]').click();
      await expect(weeks(page).locator('.ns-row', { hasText: 'Scale · CAT scale' })).toContainText('$25.00');
      await weeks(page).getByRole('button', { name: /Scale · CAT scale/ }).click();
      const edit = page.getByRole('dialog', { name: 'Change the cost' });
      await edit.getByRole('button', { name: 'Delete this cost' }).click();
      await page.getByRole('dialog', { name: 'Delete this cost?' }).getByRole('button', { name: 'Delete cost' }).click();
      await expect(hero(page)).toHaveText(`$${before.toLocaleString('en-US')}`);
    });

    test('the Trips · Week · Month control stays put when the view changes', async ({ page }) => {
      await boot(page);
      await expect(hero(page)).toBeVisible();
      const tabs = weeks(page).getByRole('tablist', { name: 'Weeks views' });
      const boxes: { x: number; width: number }[] = [];
      await expect(weeks(page).getByRole('tab')).toHaveText(['Trips', 'Week', 'Month']);
      for (const [name, ready] of [['Trips', '.wk-rail'], ['Month', '.wk-cal'], ['Week', '.wk-hero']] as const) {
        const before = await tabs.boundingBox();
        await weeks(page).getByRole('tab', { name, exact: true }).click();
        await expect(weeks(page).locator(ready).first()).toBeVisible();
        const after = await tabs.boundingBox();
        boxes.push({ x: before!.x, width: before!.width }, { x: after!.x, width: after!.width });
      }
      for (const b of boxes) { expect(b.x).toBeCloseTo(boxes[0]!.x, 0); expect(b.width).toBeCloseTo(boxes[0]!.width, 0); }
    });

    test('Trips and Month; 44 px targets; axe in light and dark', async ({ page }) => {
      await boot(page);
      await expect(hero(page)).toBeVisible();
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await setTheme(page, theme);
        await weeks(page).getByRole('tab', { name: 'Week' }).click();
        await expect(hero(page)).toBeVisible();
        await noOverflow(page);
        await tapTargets(page);
        await axe(page);
        await page.screenshot({ path: `tests/e2e/shots/weeks-week-${vp.name}-${theme}.png`, fullPage: true });
        // every tile opens its screen
        for (const id of ['miles', 'fuel', 'perMile', 'hours', 'between']) {
          await weeks(page).locator(`.wk-tile[data-tile="${id}"]`).click();
          await expect(weeks(page).locator('.wk-detail').last()).toBeVisible();
          await back(page);
        }
        // no figure per hour on the Week or the Trips (owner, 2026-12-18)
        expect(await weeks(page).locator('.wk-body').innerText()).not.toMatch(/\/h\b|per hour/i);
        await weeks(page).getByRole('tab', { name: 'Trips' }).click();
        await expect(weeks(page).locator('.wk-card')).toHaveCount(3);
        expect(await weeks(page).locator('.wk-body').innerText()).not.toMatch(/\/h\b|per hour/i);
        await noOverflow(page);
        await axe(page);
        await page.screenshot({ path: `tests/e2e/shots/weeks-trips-${vp.name}-${theme}.png`, fullPage: true });
        // a gap on the timeline opens its screen: its hours, stops and fuel (Part 8)
        await weeks(page).locator('.wk-gap').first().click();
        await expect(weeks(page).locator('.wk-gap-screen')).toBeVisible();
        await tapTargets(page, weeks(page).locator('.wk-gap-screen'));
        await axe(page);
        await page.goBack();
        await expect(weeks(page).locator('.wk-rail')).toBeVisible();
        await weeks(page).getByRole('button', { name: 'Earned', exact: true }).click();
        await expect(weeks(page).getByRole('button', { name: 'Earned', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await noOverflow(page);
        await tapTargets(page);
        await axe(page);
        await weeks(page).getByRole('button', { name: 'Newest', exact: true }).click();
        await weeks(page).getByRole('tab', { name: 'Month' }).click();
        const december = weeks(page).locator('.wk-month', { hasText: 'December' });
        await expect(december).toHaveAttribute('aria-current', 'true');
        await expect(weeks(page).locator('.wk-mhero')).toContainText('December so far');
        // the calendar: Monday-first rows, today ringed, each week's net at the end of its row
        await expect(weeks(page).locator('.wk-cal-day[data-today]')).toHaveText('9');
        await expect(weeks(page).locator('.wk-trio')).toContainText('MPG');
        await expect(weeks(page).locator('.wk-trio')).not.toContainText('/ hour'); // no $/h anywhere on Weeks (owner)
        await noOverflow(page);
        await tapTargets(page);
        await axe(page);
        await page.screenshot({ path: `tests/e2e/shots/weeks-month-${vp.name}-${theme}.png`, fullPage: true });
        // a week's net opens that week
        await weeks(page).locator('button.wk-cal-net').first().click();
        await expect(hero(page)).toBeVisible();
        await page.getByRole('button', { name: 'Data' }).click();
        const data = weeks(page).getByRole('group', { name: 'Data' });
        for (const item of ['Fill-ups', 'Recorded days', 'Costs', 'Statements', 'Mileage log', 'Audit']) await expect(data.getByRole('button', { name: new RegExp(item) })).toBeVisible();
        await tapTargets(page, data);
        await axe(page);
        // Part 13: the audit report, as text to copy; no dollar amount in it
        await data.getByRole('button', { name: /Audit/ }).click();
        const report = weeks(page).getByLabel('The audit report');
        await expect(report).toContainText('I1 Trips and gaps tile the time');
        await expect(report).toContainText('## Weeks: miles cross-check');
        expect(await report.textContent()).not.toContain('$');
        await expect(weeks(page).getByRole('button', { name: 'Copy the report' })).toBeVisible();
        await noOverflow(page);
        await axe(page);
        await page.goBack();
        await page.goBack();
        await weeks(page).getByRole('tab', { name: 'Week' }).click();
      }
    });
  });
}

// The whole of each view at the owner's devices (2026-12-18), for review: a viewport tall enough to hold the page.
test.describe('device screenshots', () => {
  test.skip(({ isMobile }) => isMobile, 'once, in the desktop project');
  for (const vp of VIEWPORTS) {
    test(`${vp.name}: Trips, Week and Month whole`, async ({ page }) => {
      await page.setViewportSize({ width: vp.viewport.width, height: 2600 });
      await boot(page, '/?tab=weeks', { facts: true });
      for (const [seg, ready] of [['Trips', '.wk-rail'], ['Week', '.wk-hero'], ['Month', '.wk-cal']] as const) {
        await weeks(page).getByRole('tab', { name: seg, exact: true }).click();
        await expect(weeks(page).locator(ready)).toBeVisible();
        await noOverflow(page);
        const h = await weeks(page).locator('.ns-stack-base .ns-content').evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom) + 24);
        await page.screenshot({ path: `tests/e2e/shots/weeks-whole-${seg.toLowerCase()}-${vp.name}.png`, clip: { x: 0, y: 0, width: vp.viewport.width, height: Math.min(h, 2600) } });
      }
    });
    test(`${vp.name}: the Trip screen whole (design C), light and dark`, async ({ page }) => {
      await page.setViewportSize({ width: vp.viewport.width, height: 2400 });
      await boot(page, '/?tab=weeks&trip=W1', { facts: true });
      const trip = weeks(page).locator('.wk-trip[data-trip="W1"]');
      await expect(trip.locator('[data-ans="time"] .wk-hours-bar [data-part="driving"]')).toBeVisible();
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        await noOverflow(page, trip);
        const h = await trip.evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom) + 24);
        await page.screenshot({ path: `tests/e2e/shots/weeks-trip-whole-${vp.name}-${theme}.png`, clip: { x: 0, y: 0, width: vp.viewport.width, height: Math.min(h, 2400) } });
      }
      await axe(page);
    });
  }
});

test.describe('the trip in time, stops, the 168 hours (Part 8)', () => {
  test.skip(({ isMobile }) => isMobile, 'once per size, in the desktop project');
  const clock = (ts: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ts);

  for (const vp of VIEWPORTS) {
    test(`${vp.name}: a stop row's times are the chart's; the trip chart, driving and Show on map`, async ({ page }) => {
      await page.setViewportSize(vp.viewport);
      await boot(page, '/?tab=weeks', { facts: true, view: 'trips' });
      await weeks(page).locator('.wk-card[data-trip="W1"]').click();
      const main = weeks(page).locator('.wk-trip[data-trip="W1"]');
      // How did it go → Driving, from the recording
      const went = await openTripSub(main, 'went');
      await expect(went.locator('.ns-row', { hasText: 'Mean moving speed' })).toContainText('mph');
      await backToTrip(page);
      const trip = await openTripSub(main, 'time');
      const chart = trip.locator('.wk-tc');
      await expect(chart).toBeVisible();
      const rows = trip.locator('.wk-stop');
      // the night's rest and the fuel stop (the stop at the shipper began before the appointment the trip starts at)
      await expect(rows).toHaveCount(2);
      for (const r of await rows.all()) {
        const n = await r.getAttribute('data-stop');
        const start = Number(await r.getAttribute('data-start')), end = Number(await r.getAttribute('data-end'));
        const piece = chart.locator(`.tr-p[data-stop="${n}"]`);
        await expect(piece).toHaveAttribute('data-start', String(start));
        await expect(piece).toHaveAttribute('data-end', String(end));
        await expect(r).toContainText(`${n} ·`);
        await expect(r).toContainText(clock(start));
      }
      await expect(chart.locator('.wk-tc-day')).toHaveCount(1); // midnight Dec 9
      await expect(trip.locator('.ns-row', { hasText: 'Arrived at the shipper' })).toBeVisible();
      await noOverflow(page, trip);
      await tapTargets(page, trip);
      await axe(page);
      await page.screenshot({ path: `tests/e2e/shots/weeks-trip-chart-${vp.name}.png` });
      // the cursor reads the chart: a time, a speed, an activity
      const plots = chart.locator('.tr-dc-plots');
      await plots.focus();
      await page.keyboard.press('Home');
      await plots.dispatchEvent('pointerleave');
      await expect(plots).toBeFocused();
      await expect(plots.locator('[aria-live]')).toContainText(/AM|PM/);
      await trip.getByRole('button', { name: /Show the recorded track on the Map/ }).click();
      await expect(page.locator('.ns-page[data-page="map"], #map').first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        const m = window.__map;
        const src = m?.getSource('trip-track') as unknown as { _data?: { geojson?: { features: unknown[] }; features?: unknown[] } } | undefined;
        return (src?._data?.geojson ?? src?._data)?.features?.length ?? 0;
      }), { timeout: 20_000 }).toBeGreaterThan(0);
    });
  }

  test('the hours bar adds up to 168 h for a past week, and to the hours since Monday this week', async ({ page }) => {
    await boot(page, '/?tab=weeks', { facts: true });
    const bar = weeks(page).locator('.wk-hours').last();
    // this week: Monday 00:00 to Wed 10:00 Eastern = 58 h
    await weeks(page).locator('.wk-tile[data-tile="hours"]').click();
    await expect(bar).toHaveAttribute('data-total-s', String(58 * 3600));
    await expect(bar.locator('.ns-legend li')).toHaveCount(7);
    await expect(bar.locator('.ns-legend li', { hasText: 'On loads: driving' })).not.toContainText(/^On loads: driving0 min/);
    await back(page);
    await weeks(page).getByRole('button', { name: 'Older week' }).click();
    await expect(stepLabel(page)).toHaveText('Last week');
    await weeks(page).locator('.wk-tile[data-tile="hours"]').click();
    await expect(bar).toHaveAttribute('data-total-s', String(168 * 3600));
    await expect(bar.locator('.ns-hero-value')).toHaveText('7 d');
    await expect(bar.locator('.ns-bar-stack')).toHaveAttribute('aria-label', /Not recorded/);
  });
});

test.describe('addresses', () => {
  test.skip(({ isMobile }) => isMobile, 'once');
  test('every old address lands on Weeks, and the bar is Today · Weeks · Log · Map', async ({ page }) => {
    await boot(page, '/');
    const nav = page.getByRole('navigation', { name: 'Pages' });
    await expect(nav.getByRole('link')).toHaveText(['Today', 'Weeks', 'Log', 'Map']);
    for (const path of ['/?tab=money', '/?tab=trips', '/?tab=loads', '/?tab=finance', '/?tab=fuel', '/?finance=1', '/?tab=Money']) {
      await page.goto(path);
      await expect(weeks(page), path).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Weeks' })).toHaveAttribute('aria-current', 'page');
      await expect.poll(() => page.evaluate(() => location.search), path).toContain('tab=weeks');
    }
  });
  test('the page opens on Trips, its first tab, when no view is remembered', async ({ page }) => {
    await boot(page, '/?tab=weeks', { view: null });
    await expect(weeks(page).getByRole('tab', { name: 'Trips' })).toHaveAttribute('aria-selected', 'true');
    await expect(weeks(page).locator('.wk-rail')).toBeVisible();
    // the top row: no large title, the currency and Settings beside the tabs
    await expect(weeks(page).locator('.wk-top').getByRole('button', { name: 'Settings' })).toBeVisible();
    await expect(weeks(page).locator('.wk-top .td-cur')).toBeVisible();
  });
  test('a trip has its own address: a reload opens it again', async ({ page }) => {
    await boot(page, '/?tab=weeks&trip=W3');
    await expect(weeks(page).locator('.wk-trip[data-trip="W3"]')).toBeVisible();
    await expect(weeks(page).locator('.ns-layer-title').last()).toHaveText('Dallas → Atlanta');
    await page.reload();
    await expect(weeks(page).locator('.wk-trip[data-trip="W3"]')).toBeVisible();
    // Back closes it and leaves Weeks on the week
    await weeks(page).getByRole('button', { name: 'Weeks', exact: true }).click();
    await expect(hero(page)).toBeVisible();
  });
});

// a one-finger side swipe, as a phone sends it (touch events through the browser's own input)
async function swipe(page: Page, fromX: number, toX: number, y = 500) {
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number) => [{ x, y, id: 1 }];
  // Keep the synthetic gesture duration independent of the CDP round-trip time under load.
  const start = Date.now() / 1000;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: start, touchPoints: at(fromX) });
  for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: start + k * 0.04, touchPoints: at(fromX + ((toX - fromX) * k) / 6) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: start + 0.28, touchPoints: [] });
  await cdp.detach();
}

test.describe('side swipes turn the week and the trip', () => {
  test.skip(({ isMobile }) => isMobile, 'once');
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('left to right: the previous week or trip; right to left: the next one', async ({ page }) => {
    await boot(page);
    await expect(stepLabel(page)).toHaveText('This week');
    await swipe(page, 80, 320);
    await expect(stepLabel(page)).toHaveText('Last week');
    await swipe(page, 320, 80);
    await expect(stepLabel(page)).toHaveText('This week');
    // a trip: W3 (Dec 2) → W1 (Dec 8) → W2 (Dec 11), its title and address follow
    await page.goto('/?tab=weeks&trip=W3');
    await expect(weeks(page).locator('.wk-trip[data-trip="W3"]')).toBeVisible();
    await swipe(page, 320, 80);
    await expect(weeks(page).locator('.wk-trip[data-trip="W1"]')).toBeVisible();
    await expect(weeks(page).locator('.ns-layer-title').last()).toHaveText('Jersey City → Oak Creek');
    await expect(weeks(page).locator('.ns-layer-sub').last()).toContainText('Loaded');
    expect(new URL(page.url()).searchParams.get('trip')).toBe('W1');
    await swipe(page, 80, 320);
    await expect(weeks(page).locator('.wk-trip[data-trip="W3"]')).toBeVisible();
    // the oldest trip has none before it; the back button still goes to Weeks
    await swipe(page, 80, 320);
    await expect(weeks(page).locator('.wk-trip[data-trip="W3"]')).toBeVisible();
    await weeks(page).getByRole('button', { name: 'Weeks', exact: true }).click();
    await expect(hero(page)).toBeVisible();
  });
});

// Part 9: a trip the fuel model ran over (its record made up and stored before the app opens): Road, Weather and Where
// the fuel went on the Trip screen, and the week's road and weather line.
test.describe('road, weather and where the fuel went (Part 9)', () => {
  test.skip(({ isMobile }) => isMobile, 'once');
  test.use({ viewport: { width: 390, height: 844 } });
  test('a modelled trip shows its climb, elevation, weather and causes; its week sums them', async ({ page }) => {
    const [from, , , to] = momentTimes(anchorsOf(LAST as unknown as Load, null))!;
    const record = {
      v: 1, kind: 'trip', loadId: 'W3', fp: 'e2e', madeAt: from, fromTs: from, toTs: to, idleGalPerH: 0.8,
      slices: [{ fromTs: from, toTs: to, gal: 110, onS: 0 }],
      parts: { baseline: 90, terrain: 12, wind: -3, idle: 6, speed: 4, stopGo: 1, total: 110 },
      terrain: { src: 'gps', climbM: 1000, descentM: 800, maxElevM: 600, minElevM: 100, steepestPct: 4.5, milesByGrade: [600, 120, 50, 10, 0] },
      profile: { d: [0, 400_000, 800_000, 1_255_000], e: [150, 600, 300, 250], g: [0, 3, -5, 1] },
      weather: { tempMinC: -1, tempMaxC: 9, tempMeanC: 4, headMps: 2.2, wetS: 7200, snowS: 1800 },
    };
    await page.addInitScript((r) => localStorage.setItem('ep:work:enrich:v1', JSON.stringify({ 'trip:W3': r })), record);
    await boot(page, '/?tab=weeks&trip=W3');
    const trip = weeks(page).locator('.wk-trip[data-trip="W3"]');
    await expect(trip).toBeVisible();
    // How did it go: the road and the weather in one line
    await expect(trip.locator('[data-ans="went"] .wk-went-box[data-id="road"]')).toContainText('3,281 ft climb · 30 min snow · 2 h rain · down to −1°C');
    const wentScreen = await openTripSub(trip, 'went');
    const value = (title: string) => wentScreen.locator('.ns-row', { hasText: title }).first().locator('.ns-row-v1');
    await expect(value('Climb')).toHaveText('3,281 ft');
    await expect(value('Highest point')).toHaveText('1,969 ft');
    await expect(value('Steepest grade')).toHaveText('4.5 % over 0.5 mi');
    await expect(value('Miles over 4 %')).toHaveText('60 mi');
    await expect(wentScreen.locator('svg.wk-elev')).toBeVisible();
    await expect(value('Temperature')).toHaveText('−1°C to 9°C · mean 4°C');
    await expect(value('Wind')).toHaveText('5 mph head wind');
    await expect(value('Snow')).toHaveText('30 min');
    await tapTargets(page, wentScreen);
    await axe(page);
    await backToTrip(page);
    // What did it cost me → Money and fuel: where the fuel went
    const money = await openTripSub(trip, 'money');
    const went = money.locator('figure.viz-dv', { hasText: 'Where the fuel went' });
    await expect(went).toBeVisible();
    await expect(went.locator('.viz-dv-row[data-id="terrain"]')).toHaveCount(1);
    await tapTargets(page, money);
    await axe(page);
    await backToTrip(page);
    // the week (last week) sums its trips' road and weather
    await weeks(page).getByRole('button', { name: 'Weeks', exact: true }).click();
    await expect(hero(page)).toBeVisible();
    await weeks(page).getByRole('button', { name: 'Older week' }).click();
    await weeks(page).locator('.wk-tile[data-tile="miles"]').click();
    const road = weeks(page).locator('.ns-group', { hasText: 'Road and weather' });
    await expect(road.locator('.ns-row', { hasText: 'Total climb' }).locator('.ns-row-v1')).toHaveText('3,281 ft');
    await expect(road.locator('.ns-row', { hasText: 'Wet hours' }).locator('.ns-row-v1')).toHaveText('2 h');
  });
});

// Part 11: the bot's Delivered tap comes before the load's appointment; the Trip Logger's stops never set a time
// (§3.1). One made-up load, Jersey City to Newark on Dec 8, both stops recorded; a tap is added on the bot's side and read with Refresh.
test.describe('the bot\'s Picked up and Delivered taps (Part 11)', () => {
  test.skip(({ isMobile }) => isMobile, 'once, in the desktop project');
  const NWK = '1 BROAD ST NEWARK, NJ 07102';
  const T1 = { ...base, id: 'T1', loadNo: 'T1', rate: 900, pickup: stopOf('12-08-2026 08:00', JC, '07097'), delivery: stopOf('12-08-2026 16:00', NWK, '07102'), miles: { deadhead: 10, loaded: 120, total: 130 } };
  const TAP_FACTS = buildFacts({
    // both addresses geocode to the mocked Photon's Newark point: the two stops stand there
    device: 'E2E-PHONE', start: '2026-12-08T12:00:00Z', lng: -74.1723667, lat: 40.735657, zones: [['2026-12-08T00:00:00Z', 'America/New_York']],
    legs: [
      { stand: true, until: '2026-12-08T15:00:00Z' }, // at the shipper
      { drive: -75, until: '2026-12-08T17:30:00Z' },
      { drive: -74.1723667, until: '2026-12-08T20:00:00Z' },
      { stand: true, until: '2026-12-08T23:00:00Z' }, // at the receiver: left at 6:00 PM by the Logger
      { drive: -73, until: '2026-12-09T02:00:00Z' },
    ],
  });
  const TIME = '.wk-trip-sub[data-trip="T1"][data-sub="time"]';
  const leftReceiver = (page: Page) => weeks(page).locator(`${TIME} .ns-row`, { hasText: 'Left the receiver' });

  test('a Delivered tap moves the trip\'s end on the Trip screen after Refresh; the recording never does', async ({ page }) => {
    let tap: Record<string, string> = {};
    await boot(page, '/?tab=weeks&trip=T1', { facts: TAP_FACTS, loads: () => [{ ...T1, ...tap }] });
    await openTripSub(weeks(page).locator('.wk-trip[data-trip="T1"]'), 'time');
    await expect(leftReceiver(page)).toContainText('4:00 PM · ≈ Appointment', { timeout: 20_000 }); // not the Logger's 6:00 PM
    await expect(weeks(page).locator(`${TIME} .ns-row`, { hasText: 'Left the shipper' })).toContainText('8:00 AM · ≈ Appointment');
    tap = { pickedUpAt: '2026-12-08T14:40:00.000Z', deliveredAt: '2026-12-08T22:15:00.000Z' };
    await weeks(page).getByRole('button', { name: 'Refresh' }).last().click();
    await expect(leftReceiver(page)).toContainText('5:15 PM · Bot');
    await expect(weeks(page).locator(`${TIME} .ns-row`, { hasText: 'Left the shipper' })).toContainText('9:40 AM · Bot');
    // the phase at the receiver now ends at the tap
    await expect(weeks(page).locator(`${TIME} .wk-phases .ns-row`, { hasText: 'At the receiver' }).first()).toContainText(/→ .*5:15 PM/);
  });
});

test.describe('correct the pickup and delivery times (Part 12)', () => {
  test.skip(({ isMobile }) => isMobile, 'once, in the desktop project');
  const NWK = '1 BROAD ST NEWARK, NJ 07102';
  const T1 = { ...base, id: 'T1', loadNo: 'T1', rate: 900, pickup: stopOf('12-08-2026 08:00', JC, '07097'), delivery: stopOf('12-08-2026 16:00', NWK, '07102'), miles: { deadhead: 10, loaded: 120, total: 130 } };
  const FIX_FACTS = buildFacts({
    device: 'E2E-PHONE', start: '2026-12-08T12:00:00Z', lng: -74.1723667, lat: 40.735657, zones: [['2026-12-08T00:00:00Z', 'America/New_York']],
    legs: [
      { stand: true, until: '2026-12-08T15:00:00Z' },
      { drive: -75, until: '2026-12-08T17:30:00Z' },
      { drive: -74.1723667, until: '2026-12-08T20:00:00Z' },
      { stand: true, until: '2026-12-08T23:00:00Z' }, // at the receiver: left at 6:00 PM by the Logger
      { drive: -73, until: '2026-12-09T02:00:00Z' },
    ],
  });
  // the moments and the sheet's row are on the trip's Stops and phases screen (design C)
  const trip = (page: Page) => weeks(page).locator('.wk-trip-sub[data-trip="T1"][data-sub="time"]');
  const moment = (page: Page, name: string) => trip(page).locator('.wk-phases .ns-row', { hasText: name });

  test('the sheet shows each moment with its source and the recorded stops near it; a correction wins, and clears', async ({ page }) => {
    await boot(page, '/?tab=weeks&trip=T1', { facts: FIX_FACTS, loads: () => [T1] });
    await openTripSub(weeks(page).locator('.wk-trip[data-trip="T1"]'), 'time');
    await expect(moment(page, 'Left the receiver')).toContainText('4:00 PM · ≈ Appointment', { timeout: 20_000 });
    await trip(page).getByRole('button', { name: /Correct the pickup and delivery times/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Correct the pickup and delivery times' });
    const left = sheet.locator('.wk-fix[data-moment="deliveryEndTs"]');
    await expect(left).toContainText('Used now: Tue, Dec 8, 4:00 PM EST · ≈ Appointment');
    await expect(left.getByLabel('Left the receiver', { exact: true })).toHaveValue('2026-12-08T16:00');
    // the stop at the receiver is offered: its start for the arrival, its end for leaving
    await expect(sheet.locator('.wk-fix[data-moment="deliveryTs"] .wk-fix-choice').first()).toContainText('3:00 PM');
    await expect(left.locator('.wk-fix-choice').first()).toContainText('Delivery');
    await expect(sheet).toContainText('Times are the local time at the shipper and at the receiver');
    for (const b of await sheet.locator('button, input').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await settled(page);
    const r = await new AxeBuilder({ page }).include('.ns-sheet').analyze();
    expect(r.violations).toEqual([]);
    await page.screenshot({ path: 'tests/e2e/shots/weeks-correct-times.png' });
    await left.getByLabel('Left the receiver', { exact: true }).fill('2026-12-08T19:30');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    await expect(moment(page, 'Left the receiver')).toContainText('7:30 PM · Corrected');
    await expect(moment(page, 'Arrived at the receiver')).toContainText('≈ Appointment'); // the others keep their source
    await expect(trip(page).locator('.wk-phases .ns-row', { hasText: 'At the receiver' }).first()).toContainText(/→ .*7:30 PM/);
    // kept over a reload (and sent to the bot by the sync)
    expect(await page.evaluate(() => localStorage.getItem('ep:work:edits:v1'))).toContain('deliveryEndTs');
    // cleared: back to the appointment
    await trip(page).getByRole('button', { name: /Correct the pickup and delivery times/ }).click();
    await expect(sheet.locator('.wk-fix[data-moment="deliveryEndTs"]')).toContainText('Corrected');
    await sheet.getByRole('button', { name: 'Clear: Left the receiver' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(moment(page, 'Left the receiver')).toContainText('4:00 PM · ≈ Appointment');
  });
});
