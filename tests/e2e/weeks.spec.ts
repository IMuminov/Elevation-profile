import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

// The Weeks page (docs/WEEKS_TRIPS_PLAN.md §6, Part 6). Everything is made up. "Now" is Wed 2026-12-09 10:00 in New
// York; this week is Dec 7 – 13, last week Nov 30 – Dec 6.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'Example Broker', weight: null, equipment: null, commodity: null, text: 'Load# x', addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z' };
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '80 COUNTY RD JERSEY CITY, NJ 07097';
const OC = '2201 E COLLEGE AVE OAK CREEK, WI 53154';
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

async function boot(page: Page, path = '/?tab=weeks') {
  await page.clock.setFixedTime(new Date('2026-12-09T15:00:00Z'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [LAST, NEXT, LIVE], fuelups: FUELUPS }) });
  });
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:safety-ack', '1');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
  });
  await page.goto(path);
}
const weeks = (page: Page) => page.locator('.ns-page[data-page="weeks"]');
const hero = (page: Page) => weeks(page).locator('.wk-hero .ns-hero-value');
const stepLabel = (page: Page) => weeks(page).locator('.ns-stepper-label strong');
const wfNet = (page: Page) => weeks(page).locator('.wk-flow .viz-wf-row[data-id="net"] .viz-wf-amt');
const workNet = (page: Page) => weeks(page).locator('.wk-work .ns-row').last().locator('.ns-row-v1');
const setTheme = (page: Page, theme: 'light' | 'dark') => page.evaluate((t) => { document.documentElement.dataset.theme = t; window.dispatchEvent(new Event('ep:theme')); }, theme);

async function noOverflow(page: Page, scope = weeks(page)) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const over = await scope.evaluate((el) => [...el.querySelectorAll<HTMLElement>('.ns-row, .ns-hero, .ns-tile, .wk-card, .wk-gap')].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent?.slice(0, 60)));
  expect(over).toEqual([]);
}
async function tapTargets(page: Page, scope = weeks(page)) {
  for (const b of await scope.locator('button, a[href]').all()) {
    const box = (await b.isVisible()) ? await b.boundingBox() : null;
    if (box && box.width > 0) expect(box.height, await b.textContent() ?? '').toBeGreaterThanOrEqual(43.5);
  }
}
async function axe(page: Page) {
  // the collapsing title fades in over .15 s: check the colours once it has settled
  // (only finite ones: the live chip pulses for ever)
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => undefined))));
  const r = await new AxeBuilder({ page }).include('.ns-page[data-page="weeks"]').exclude('[data-collapsed="false"] > .ns-topbar-title').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

const VIEWPORTS = [
  { name: 'phone', viewport: { width: 390, height: 844 } },
  { name: 'iPad', viewport: { width: 1024, height: 1366 } },
  { name: '1440', viewport: { width: 1440, height: 900 } },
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
      await expect(wfNet(page)).toHaveText(net);
      // last week: every trip has a net, so the week by the work is shown and ends on the same net (I8)
      await weeks(page).getByRole('button', { name: 'Older week' }).click();
      await expect(stepLabel(page)).toHaveText('Last week');
      const lastNet = await hero(page).innerText();
      await expect(wfNet(page)).toHaveText(lastNet);
      await expect(workNet(page)).toHaveText(lastNet);
      await noOverflow(page);
      await tapTargets(page);

      // the card of last week's trip, then its screen
      const card = weeks(page).locator('.wk-card[data-trip="W3"]');
      const earned = await card.locator('.wk-card-earned').innerText();
      const gross = await card.locator('.wk-card-gross').innerText();
      const line2 = await card.locator('.wk-card-l2').innerText();
      await card.click();
      const trip = weeks(page).locator('.wk-trip[data-trip="W3"]');
      await expect(trip.locator('.wk-trip-hero .ns-hero-value')).toHaveText(earned);
      await expect(trip.locator('.wk-trip-hero .ns-hero-sub')).toHaveText(`from ${gross.replace(' gross', '')} gross`);
      const took = await trip.locator('.ns-tile', { hasText: 'Took' }).locator('.ns-tile-v').innerText();
      expect(line2).toContain(took);
      expect(line2).toContain('780 mi');
      await expect(trip.locator('.viz-wf-row[data-id="net"]').first().locator('.viz-wf-amt')).toHaveText(earned.replace('≈ ', ''));
      await expect(trip.locator('.ns-row', { hasText: 'Loaded miles' })).toContainText('780 mi · the load');
      await expect.poll(() => page.evaluate(() => location.search)).toContain('trip=W3');
      await noOverflow(page, trip);
      await tapTargets(page, trip);
      await page.screenshot({ path: `tests/e2e/shots/weeks-trip-${vp.name}.png` });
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
      await expect(wfNet(page)).toHaveText(`$${(before - 25).toLocaleString('en-US')}`);
      await expect(weeks(page).locator('.ns-row', { hasText: 'Scale · CAT scale' })).toContainText('$25.00');
      await expect(weeks(page).locator('.wk-flow .viz-wf-row[data-id="oneoff"]')).toContainText('$25');
      expect(await thisWeek()).toBe(thisBefore);
      // tap to change it, then delete it: the net is back
      await weeks(page).getByRole('button', { name: /Scale · CAT scale/ }).click();
      const edit = page.getByRole('dialog', { name: 'Change the cost' });
      await edit.getByRole('button', { name: 'Delete this cost' }).click();
      await expect(hero(page)).toHaveText(`$${before.toLocaleString('en-US')}`);
    });

    test('Trips and Month; 44 px targets; axe in light and dark', async ({ page }) => {
      await boot(page);
      await expect(hero(page)).toBeVisible();
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await setTheme(page, theme);
        await weeks(page).getByRole('tab', { name: 'Week' }).click();
        await expect(hero(page)).toBeVisible();
        await axe(page);
        // a gap row opens in place and stays open over a redraw (the theme switch redraws the week)
        const gap = weeks(page).locator('.wk-gap').first();
        if ((await gap.getAttribute('aria-expanded')) !== 'true') await gap.click();
        await expect(gap).toHaveAttribute('aria-expanded', 'true');
        await expect(weeks(page).locator('.wk-gap-body').first()).toBeVisible();
        await axe(page);
        await page.screenshot({ path: `tests/e2e/shots/weeks-week-${vp.name}-${theme}.png` });
        await weeks(page).getByRole('tab', { name: 'Trips' }).click();
        await expect(weeks(page).locator('.wk-card')).toHaveCount(3);
        await weeks(page).getByRole('button', { name: 'Earned', exact: true }).click();
        await expect(weeks(page).getByRole('button', { name: 'Earned', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await noOverflow(page);
        await tapTargets(page);
        await axe(page);
        await weeks(page).getByRole('button', { name: 'Newest', exact: true }).click();
        await weeks(page).getByRole('tab', { name: 'Month' }).click();
        const december = weeks(page).locator('.ns-month-wrap .ns-row-btn', { hasText: 'December 2026' });
        await expect(december).toBeVisible();
        await noOverflow(page);
        await tapTargets(page);
        await axe(page);
        await december.click();
        await expect(weeks(page).getByRole('group', { name: 'December 2026' })).toContainText('Net per hour');
        await axe(page);
        await page.goBack();
        await page.getByRole('button', { name: 'Data' }).click();
        const data = weeks(page).getByRole('group', { name: 'Data' });
        for (const item of ['Fill-ups', 'Recorded days', 'Costs', 'Statements', 'Mileage log']) await expect(data.getByRole('button', { name: new RegExp(item) })).toBeVisible();
        await tapTargets(page, data);
        await axe(page);
        await page.goBack();
      }
    });
  });
}

test.describe('addresses', () => {
  test.skip(({ isMobile }) => isMobile, 'once');
  test('every old address lands on Weeks, and the bar is Today · Weeks · Map', async ({ page }) => {
    await boot(page, '/');
    const nav = page.getByRole('navigation', { name: 'Pages' });
    await expect(nav.getByRole('link')).toHaveText(['Today', 'Weeks', 'Map', 'Settings']);
    for (const path of ['/?tab=money', '/?tab=trips', '/?tab=loads', '/?tab=finance', '/?tab=fuel', '/?finance=1', '/?tab=Money']) {
      await page.goto(path);
      await expect(weeks(page), path).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Weeks' })).toHaveAttribute('aria-current', 'page');
      await expect.poll(() => page.evaluate(() => location.search), path).toContain('tab=weeks');
    }
  });
  test('a trip has its own address: a reload opens it again', async ({ page }) => {
    await boot(page, '/?tab=weeks&trip=W3');
    await expect(weeks(page).locator('.wk-trip[data-trip="W3"]')).toBeVisible();
    await expect(weeks(page).locator('.ns-layer-title').last()).toHaveText('Dallas, TX → Atlanta, GA');
    await page.reload();
    await expect(weeks(page).locator('.wk-trip[data-trip="W3"]')).toBeVisible();
    // Back closes it and leaves Weeks on the week
    await weeks(page).getByRole('button', { name: 'Weeks', exact: true }).click();
    await expect(hero(page)).toBeVisible();
  });
});
