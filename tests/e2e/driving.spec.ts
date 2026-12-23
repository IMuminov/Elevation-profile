import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { daysFrom, FOUR_WEEKS, HOME, type Row } from '../unit/habits/daysKit';
import { lngFor } from '../unit/work/factsKit';
import { goTab, mockGeocodeAndRoute, mockMapNetwork } from './helpers';

// Log → Driving (owner's choice R, 2026-12-23): the road and the driver's view. Every day and place here is made up.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const FACTS = daysFrom(FOUR_WEEKS);
const STOPS: { stops: unknown[][] } = { stops: [[HOME, 35.2, '1', 'P', 'Pilot', '1 Test Rd', 'Amarillo', 'TX'], [HOME + 3.1, 35.2, '2', 'F', 'Flying J', '2 Test Rd', 'Weatherford', 'OK'], [HOME + 6, 35.2, '3', 'P', 'Pilot', '3 Test Rd', 'Joplin', 'MO']] };

async function boot(page: Page, facts: unknown[] = FACTS, login = true): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-20T18:00:00Z') });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.route('**/stops/pilot-flying-j.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(STOPS) }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const days = new URL(r.request().url()).pathname.endsWith('/trip/days');
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(days ? { tz: 'America/Chicago', devices: [], days: [] } : { loads: [], fuelups: [] }) });
  });
  await page.addInitScript(([list, auth]) => {
    if (auth) localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1');
    // what pulling away was on two made-up days
    localStorage.setItem('ep:launches:v1', JSON.stringify({ 'trip:day:X:2026-12-18': { n: 1, s: [47, 48, 49] }, 'trip:day:X:2026-12-19': { n: 1, s: [46, 50] } }));
    const open = indexedDB.open('ep-trip', 2);
    open.onupgradeneeded = () => { for (const n of ['days', 'summaries', 'facts']) if (!open.result.objectStoreNames.contains(n)) open.result.createObjectStore(n); };
    open.onsuccess = () => {
      const tx = open.result.transaction('facts', 'readwrite');
      for (const f of list as { deviceId: string; date: string }[]) tx.objectStore('facts').put(f, `facts:${f.deviceId}:${f.date}`);
      tx.oncomplete = () => open.result.close();
    };
  }, [facts, login] as const);
  await page.goto('/?debug&tab=log');
  await page.locator('.ns-page[data-page="log"]').getByRole('tab', { name: 'Driving' }).first().click();
}
const dr = (page: Page) => page.locator('.dr-page');

test('the usual day is a road with the habits beside it; a shield shows that day', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await boot(page);
  const road = dr(page).locator('.dr-road');
  await expect(road.getByRole('heading')).toHaveText('Your usual day');
  await expect(road.locator('.dr-head')).toContainText('Without stopping2 h 24');
  await expect(road.locator('.dr-head')).toContainText('Each stop30 min');
  await expect(road.locator('.dr-speed')).toContainText('70');
  await expect(road.locator('.dr-diamond')).toHaveText([/EARLIER\s*STARTS|LONGER\s*DAYS/, /EARLIER\s*STARTS|LONGER\s*DAYS/]);
  await expect(road.locator('.dr-board li').first()).toContainText(/ mi from Amarillo/);
  await expect(road.locator('.dr-pill')).toHaveCount(3);
  await dr(page).getByRole('button', { name: 'Tue, Dec 15', exact: true }).click();
  await expect(road.getByRole('heading')).toHaveText('Tue, Dec 15');
  await expect(road.locator('.dr-exit').first()).toHaveAttribute('data-tone', 'held');
  await expect(road.locator('.dr-exit').first()).toContainText('held 2 h 20');
  await expect(road.locator('.dr-exit').first()).toContainText('9:18 AM');
  await expect(road.locator('.dr-diamond')).toHaveText([/PAST\s*YOUR\s*USUAL/, /PAST\s*YOUR\s*USUAL/]);
  await expect(dr(page).getByRole('button', { name: 'Tue, Dec 15', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('the driver’s view: from the truck, from a stop, the next sign, playing, and back to the road', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await boot(page);
  await dr(page).getByRole('button', { name: 'Tue, Dec 15', exact: true }).click();
  await dr(page).getByRole('button', { name: /^STOP 1\s*9:18 AM/ }).click();
  const cab = dr(page).locator('.dr-cab');
  await expect(cab.locator('.dr-clock')).toHaveText(/^9:1[78] AM$/);
  await expect(cab.locator('.dr-hang:not([hidden]) .dr-exit')).toBeVisible();
  const range = cab.getByRole('slider', { name: 'Move through the day' });
  await range.fill('400');
  await expect(cab.locator('.dr-state')).toHaveText('Held');
  await expect(cab.locator('.dr-sofar')).toContainText('waiting');
  await cab.getByRole('button', { name: 'Next sign' }).click();
  await page.clock.runFor(2500);
  await expect(cab.locator('.dr-state')).toHaveText('Driving');
  const before = await range.inputValue();
  await cab.getByRole('button', { name: 'Drive', exact: true }).click();
  await expect(cab.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.clock.runFor(1500);
  expect(Number(await range.inputValue())).toBeGreaterThan(Number(before));
  await cab.getByRole('button', { name: 'Pause' }).click();
  await cab.getByRole('button', { name: /The road/ }).click();
  await expect(dr(page).locator('.dr-road')).toBeVisible();
  await expect(cab).toHaveCount(0);
  await dr(page).getByRole('button', { name: 'Drive this day: Tue, Dec 15' }).click();
  await cab.getByRole('button', { name: 'Drive', exact: true }).click();
  await page.clock.runFor(60_000);
  await expect(cab.locator('.dr-state')).toHaveText('Parked');
  await expect(cab.locator('.dr-park')).toContainText(/driven.*Amarillo, TX/);
});

test('an iPad shows both side by side; a stop on the road moves the driver’s view', async ({ page }) => {
  await page.setViewportSize({ width: 1032, height: 1376 });
  await boot(page);
  await expect(dr(page).locator('.dr-road')).toBeVisible();
  await expect(dr(page).locator('.dr-cab')).toBeVisible();
  await expect(dr(page).getByRole('button', { name: /The road/ })).toHaveCount(0);
  await dr(page).getByRole('button', { name: 'Thu, Dec 17', exact: true }).click();
  await dr(page).getByRole('button', { name: /^STOP 1\s*9:36 AM/ }).click();
  await expect(dr(page).locator('.dr-clock')).toHaveText(/^9:3[56] AM$/);
});

test('the places visited most, by name', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  // out one day and back the next, over the same two stops
  const rows = FOUR_WEEKS.slice(-8).map((r): Row => [r[0], 12, 2.5, .5, 2, .5, 2.5]);
  const mi = (n: number): number => HOME + lngFor(n, 35.2);
  STOPS.stops.push([mi(175), 35.2, '4', 'F', 'Flying J', '4 Test Rd', 'Weatherford', 'OK'], [mi(315), 35.2, '5', 'P', 'Pilot', '5 Test Rd', 'Muskogee', 'OK']);
  await boot(page, daysFrom(rows));
  const board = dr(page).locator('.dr-board li');
  await expect(board).toHaveText([/Flying J\s*Weatherford\s*8×/, /Pilot\s*Muskogee\s*8×/, /Pilot\s*Amarillo\s*4×/, /151 mi from Joplin\s*MO\s*4×/]);
  await board.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'tests/e2e/shots/driving-places.png' });
  await dr(page).getByRole('button', { name: 'Tue, Dec 15', exact: true }).click();
  await expect(dr(page).locator('.dr-exit').first()).toContainText(/(Weatherford|Muskogee)\s*parked 30 min/);
});

test('the switch is remembered; no days, and logged out, say so', async ({ page, browser }) => {
  await boot(page, []);
  await expect(dr(page)).toContainText('No driving days yet.');
  await dr(page).getByRole('tab', { name: 'Fill-ups' }).click();
  await expect(dr(page)).toBeHidden();
  await expect(page.locator('.ns-page[data-page="log"]')).toContainText('No fill-ups yet.');
  await page.locator('.ns-page[data-page="log"]').getByRole('tab', { name: 'Driving' }).first().click();
  await goTab(page, 'today');
  await goTab(page, 'log');
  await expect(dr(page)).toBeVisible();
  const other = await (await browser.newContext()).newPage();
  await boot(other, [], false);
  await dr(other).getByRole('button', { name: 'Open Weeks' }).click();
  await expect(other.locator('.ns-page[data-page="weeks"]')).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`fits every screen, axe clean (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 402, height: 874 });
    await boot(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(dr(page).locator('.dr-board')).toBeVisible();
    const axe = async (): Promise<void> => {
      // the signs in the driver's view fade in from the distance; the same signs are checked at full strength on the road
      const r = await new AxeBuilder({ page }).include('.dr-page').exclude('.dr-hangs').analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    };
    for (const [name, w, hgt] of [['s26', 360, 780], ['iphone', 402, 874], ['land', 874, 402], ['ipad', 1032, 1376], ['ipad-wide', 1376, 1032]] as const) {
      await page.setViewportSize({ width: w, height: hgt });
      await page.clock.runFor(100);
      const road = dr(page).locator('.dr-road');
      expect(await dr(page).evaluate((e) => [...e.querySelectorAll('.dr-road, .dr-cab')].every((x) => x.scrollWidth <= x.clientWidth)), name).toBe(true);
      for (const s of ['.dr-road button', '.dr-shields button']) for (const b of await dr(page).locator(s).all()) expect((await b.boundingBox())!.height, `${name} ${s}`).toBeGreaterThanOrEqual(43.5);
      await page.screenshot({ path: `tests/e2e/shots/driving-${name}-${theme}.png` });
      if (await dr(page).locator('.dr-cab').count()) continue;
      if (name === 'iphone') {
        await axe();
        const tall = await road.evaluate((e) => e.scrollHeight);
        await page.setViewportSize({ width: w, height: tall });
        await page.clock.runFor(100);
        await page.screenshot({ path: `tests/e2e/shots/driving-road-${theme}.png` });
        await page.setViewportSize({ width: w, height: hgt });
        await page.clock.runFor(100);
      }
      await dr(page).getByRole('button', { name: /^Drive this day/ }).click();
      for (const b of await dr(page).locator('.dr-cab button').all()) expect((await b.boundingBox())!.height, `${name} cab`).toBeGreaterThanOrEqual(43.5);
      await page.screenshot({ path: `tests/e2e/shots/driving-cab-${name}-${theme}.png` });
      if (name === 'iphone') await axe();
      await dr(page).getByRole('button', { name: /The road/ }).click();
    }
  });
}
