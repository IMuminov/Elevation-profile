import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTab, mockGeocodeAndRoute, mockMapNetwork, backToTrip, openDataItem, openSettings, openTripSub, weeksPage, settled } from './helpers';

// The loads from the Telegram load-board bot, after a Telegram login. They were the Money page's rows; since
// docs/WEEKS_TRIPS_PLAN.md Part 12 they are the Weeks trips (the old ?tab=loads address opens Weeks).
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = {
  broker: 'MADE-UP FREIGHT', weight: null, equipment: null, commodity: null, text: 'Broker: MADE-UP FREIGHT\nLoad# MADE-LOAD-1',
  addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z',
};
const JC = '100 TEST RD JERSEY CITY, NJ 07097';
const OC = '500 E SAMPLE AVE OAK CREEK, WI 53154';
const DAL = '10 MAIN ST DALLAS, TX 75201';
const ATL = '500 PEACHTREE ST ATLANTA, GA 30303';
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
// "now" in these tests is Wed 2026-12-09 10:00 in New York (15:00Z); the week is Mon Dec 7 – Sun Dec 13
const LIVE = { ...base, id: 'MADE-LOAD-1', loadNo: 'MADE-LOAD-1', rate: 2400, pickup: stopOf('12-08-2026 08:00', JC, '07097'), delivery: stopOf('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
const NEXT = { ...base, id: 'T2', loadNo: 'T2', rate: 1000, pickup: stopOf('12-11-2026', DAL, '75201'), delivery: stopOf('12-12-2026', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };
// Saturday pickup, Monday delivery: counts in LAST week
const SATMON = { ...base, id: 'T3', loadNo: 'T3', rate: 1500, pickup: stopOf('12-05-2026 08:00', DAL, '75201'), delivery: stopOf('12-07-2026 09:00', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };
const OLDER = { ...base, id: 'T0001', loadNo: 'T0001', rate: null, pickup: stopOf('12-01-2026', DAL, '75201'), delivery: stopOf('12-02-2026', ATL, '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };
const ALL = [OLDER, SATMON, NEXT, LIVE];

async function mockBot(page: Page, loads: unknown[] = ALL): Promise<string[]> {
  const auths: string[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/bot')) return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ username: 'my_loads_bot' }) });
    const auth = r.request().headers()['authorization'] ?? '';
    auths.push(auth);
    if (!auth.startsWith('tg ') && !auth.startsWith('tma ')) return r.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: JSON.stringify({ message: 'Log in with Telegram again.' }) });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads }) });
  });
  // Telegram's login button script: a stand-in that "logs in" when clicked
  await page.route('https://telegram.org/js/telegram-widget.js**', (r) => r.fulfill({ contentType: 'text/javascript', body: `(() => {
    const s = document.currentScript; const b = document.createElement('button'); b.textContent = 'Log in as @' + s.dataset.telegramLogin;
    b.style.minHeight = '44px'; b.onclick = () => window.epTelegramAuth({ id: 7, first_name: 'J', auth_date: 1765000000, hash: 'abc' }); s.after(b); })();` }));
  return auths;
}

async function boot(page: Page, path = '/?debug&tab=loads') {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(path);
}

/** A trip's card on Trips, or its tile on the Week. */
const card = (page: Page, id: string) => weeksPage(page).locator(`.wk-card[data-trip="${id}"], .wk-ttile[data-trip="${id}"]`).first();
/** Weeks → a trip's screen. */
async function openTrip(page: Page, id: string) {
  const screen = weeksPage(page).locator(`.wk-trip[data-trip="${id}"]`);
  await card(page, id).click();
  await expect(screen).toBeVisible();
  return screen;
}

test('log in with Telegram, then the bot\'s loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const auths = await mockBot(page);
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1')); // the live load starts navigation after the reload; its safety notice would cover the page
  await boot(page);
  const p = weeksPage(page);
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible(); // the old Loads address opens Weeks, which holds the login
  await p.getByRole('button', { name: 'Log in as @my_loads_bot' }).click();
  await expect(card(page, 'MADE-LOAD-1')).toBeVisible();
  await expect(card(page, 'MADE-LOAD-1').locator('.wk-card-l3')).toContainText('/mi gross');
  // the trip's screen: the load number and broker under the title, and the load's gross
  const trip = await openTrip(page, 'MADE-LOAD-1');
  await expect(trip.locator('[data-ans="made"] .wk-ans-sub')).toContainText('from $2,400 gross');
  await expect(trip).toContainText('MADE-LOAD-1 · MADE-UP FREIGHT');
  expect(auths.at(-1)).toMatch(/^tg [\w-]+$/);
  // stays logged in after a reload; Log out (on Settings → Account) returns to the login
  await page.reload();
  await expect(trip).toBeVisible(); // the trip's address opens its screen again
  await openSettings(page);
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Load-board bot/ }).click();
  await page.getByRole('dialog', { name: 'Log out?' }).getByRole('button', { name: 'Log out' }).click();
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Load-board bot Log in/ }).click();
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
  // a refused login asks to log in again
  await page.evaluate(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'x' })));
  await page.route(`${API}/loads`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await page.goto('/?debug&tab=weeks');
  await expect(p.getByRole('alert')).toContainText('Log in with Telegram again.');
});

// A live load can start navigation before the week stepper or trip card is clicked.
const loggedIn = (page: Page) => page.addInitScript(() => { localStorage.setItem('ep:safety-ack','1'); if (!sessionStorage.getItem('ep:seeded')) { sessionStorage.clear(); sessionStorage.setItem('ep:seeded', '1'); } localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })); });

test('Weeks · Trips and Week: the week\'s trips, the loaded one first; the Sat→Mon load in last week; the no-rate load says so', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await loggedIn(page);
  await boot(page);
  const p = weeksPage(page);
  // Trips (the page's first view): the loaded trip says so, the booked one too
  await expect(p.getByRole('tab', { name: 'Trips', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(card(page, 'MADE-LOAD-1').locator('.wk-live-chip')).toHaveText('Loaded');
  await expect(card(page, 'T2').locator('.wk-chip')).toHaveText('Booked');
  // Week
  await p.getByRole('tab', { name: 'Week', exact: true }).click();
  const label = p.locator('.wk-step-label');
  await expect(label).toHaveText('This week · Dec 7 – 13');
  await expect(p.locator('.wk-hero .wk-hero-sub')).toContainText('from $3,400 gross');
  // the week's trips: the loaded trip first, then the booked one
  const tiles = p.locator('.wk-ttile');
  await expect(tiles).toHaveCount(2);
  await expect(tiles.first()).toHaveAttribute('data-trip', 'MADE-LOAD-1');
  await expect(tiles.first().locator('.wk-live-chip')).toHaveText('Loaded');
  await expect(tiles.nth(1)).toHaveAttribute('data-trip', 'T2');
  // last week: the Sat→Mon load is there (a Monday delivery of a Saturday pickup), the no-rate one says so
  await p.getByRole('button', { name: 'Older week' }).click();
  await expect(label).toHaveText('Last week · Nov 30 – Dec 6');
  await expect(p.locator('.wk-ttile[data-trip="T3"]')).toContainText('Sat');
  await expect(p.locator('.wk-ttile[data-trip="T0001"]')).toBeVisible();
  await expect(p.locator('.wk-hero .ns-wait-chip')).toContainText('1 trip without a rate');
  const t3 = await openTrip(page, 'T3');
  // the load row names its week; the bar, its days (Sat Dec 5 → Mon Dec 7)
  await expect(t3.getByRole('button', { name: /^The load/ })).toContainText('Last week');
  await expect(p.locator('.ns-layer-sub').last()).toHaveText('Dec 5 – 7 · 780 mi · Closed');
  await page.goBack();
  const t0 = await openTrip(page, 'T0001');
  await expect(t0.locator('[data-ans="made"] .wk-ans-sub')).toHaveText('no rate yet');
  await page.goBack();
  await p.getByRole('button', { name: 'Newer week' }).click();
  await expect(card(page, 'MADE-LOAD-1').locator('.wk-live-chip')).toHaveText('Loaded');
  // +35 h = Fri 02:00Z: the delivery appointment (Thu 18:00 Wisconsin) is over, but nothing says the load was delivered
  // (no Delivered tap, not seen at the receiver): it stays on the road (owner, 2026-12-17; src/work/held.ts)
  await page.clock.fastForward('35:00:00');
  await page.clock.runFor(31_000);
  await expect(card(page, 'MADE-LOAD-1').locator('.wk-live-chip')).toHaveText('Loaded');
});

test('phone: a trip opens its screen, with Open the route on the Map', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await loggedIn(page);
  await boot(page);
  const p = weeksPage(page);
  const trip = await openTrip(page, 'T2');
  const money = await openTripSub(trip, 'money');
  await expect(money.locator('.wk-receipt')).toContainText('Gross');
  await backToTrip(page);
  await trip.getByRole('button', { name: /^Open the route on the Map/ }).click();
  await expect(page).toHaveURL(/tab=map/);
  await expect(p).toBeHidden();
  await page.waitForFunction(() => (window.__store?.get().waypoints.length ?? 0) === 2);
  expect(await page.evaluate(() => window.__store!.get().routeSource)).toEqual({ kind: 'load', loadId: 'T2' });
});

test('opened from the bot\'s button in Telegram: logged in with no extra step', async ({ page }) => {
  const auths = await mockBot(page);
  const init = 'user=%7B%22id%22%3A7%7D&auth_date=1765000000&hash=abc';
  await boot(page, `/?finance=1#tgWebAppData=${encodeURIComponent(init)}&tgWebAppVersion=8.0`);
  // the login link opens Weeks, with the loads it read
  await expect(weeksPage(page)).toBeVisible();
  await expect(weeksPage(page).locator('.wk-rail').first()).toBeVisible(); // on Trips, its first view
  await expect(card(page, 'MADE-LOAD-1').locator('.wk-card-title')).toHaveText('Jersey City → Oak Creek');
  expect(auths.at(-1)).toBe(`tma ${init}`);
  expect(page.url()).not.toContain('tgWebAppData');
  expect(page.url()).not.toContain('finance=1');
});

test('a trip\'s screen: layout and accessibility on phone and iPad', async ({ page }) => {
  await mockBot(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1');
  });
  await boot(page);
  const trip = await openTrip(page, 'MADE-LOAD-1');
  for (const [w, h, name] of [[390, 844, 'phone'], [1180, 820, 'ipad-landscape']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect(trip).toBeVisible(); // the open trip survives the resize
    // polled: the page lays itself out again for the new width
    await expect.poll(() => trip.locator('button:visible, summary:visible').evaluateAll((els) =>
      els.filter((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5; }).map((e) => `${(e.textContent || e.tagName).slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`)), { message: `${name} small targets`, timeout: 15_000 }).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} no sideways scroll`).toBe(true);
    await page.screenshot({ path: `test-results/weeks-trip-${name}.png` });
  }
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await settled(page);
    const res = await new AxeBuilder({ page }).include('.ns-page[data-page="weeks"]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(res.violations.map((v) => `${theme} ${v.id}: ${v.nodes[0]?.html.slice(0, 80)}`)).toEqual([]);
  }
});

test('mileage log (Weeks → Data): miles since pickup, loaded miles of the loads since then, the rest is deadhead + personal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1'); // the live load starts navigation; its safety notice would cover the page
    // a made-up log; only when nothing is saved, so the reload below keeps what the test added
    if (!localStorage.getItem('ep:mileage-log:v1')) {
      localStorage.setItem('ep:mileage-log:v1', JSON.stringify({ start: { date: '2026-12-02', place: 'Springfield, OH' }, readings: [{ id: 'made-up', date: '2026-12-11', miles: 5432.1 }] }));
    }
  });
  await boot(page);
  const screen = await openDataItem(page, 'Mileage log');
  const card = screen.getByRole('region', { name: /Mileage log/ });
  // the made-up reading (12/11, 5,432.1 mi since 12/02); SATMON (780) is the only load delivered by then
  // whose pickup is on/after Dec 2 apart from LIVE (870, delivered 12/10); NEXT is delivered 12/12: not counted yet
  await expect(card).toContainText('5,432.1 mi');
  await expect(card).toContainText('Loaded 1,650 mi');
  await expect(card).toContainText('Deadhead + personal 3,782 mi');
  const show = card.getByRole('button', { name: 'Show the mileage log' });
  if (await show.isVisible()) await show.click();
  await expect(card).toContainText('Not counted yet');
  await card.getByLabel('Miles since pickup').fill('5000');
  await card.getByLabel('Date').fill('2026-12-09');
  await card.getByRole('button', { name: 'Save reading' }).click();
  await expect(card.locator('.mileage-row')).toHaveCount(2);
  await expect(card).toContainText('since the reading before: 432.1 mi driven');
  await card.getByLabel('Date').fill('2026-12-09');
  await card.getByLabel('Miles since pickup').fill('7000');
  await card.getByRole('button', { name: 'Save reading' }).click();
  await expect(card.getByRole('alert')).toContainText('More than the 2026-12-11 reading');
  await page.reload();
  await openDataItem(page, 'Mileage log');
  await expect(page.locator('.mileage-row')).toHaveCount(2); // saved on the device
  await page.screenshot({ path: 'test-results/loads-mileage-phone.png', fullPage: true });
});

test('mileage log: a truck change and a time not in the truck (a rental car to the new truck) are saved', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1');
    if (!localStorage.getItem('ep:mileage-log:v1')) { // a made-up log
      localStorage.setItem('ep:mileage-log:v1', JSON.stringify({ start: { date: '2026-12-02', place: 'Springfield, OH' }, readings: [{ id: 'made-up', date: '2026-12-11', miles: 5432.1 }] }));
    }
  });
  await boot(page);
  const screen = await openDataItem(page, 'Mileage log');
  const card = screen.getByRole('region', { name: /Mileage log/ });
  const show = card.getByRole('button', { name: 'Show the mileage log' });
  if (await show.isVisible()) await show.click();
  // made-up times and places
  await card.getByLabel('From').fill('2026-12-08T08:00');
  await card.getByLabel('To').fill('2026-12-08T07:00');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(card.getByRole('alert')).toContainText('The end must be after the start.');
  await card.getByLabel('To').fill('2026-12-08T15:00');
  await card.getByLabel('Note').fill('Rental car to the new truck');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(card.locator('.truck-events')).toContainText('Rental car to the new truck');
  await card.getByLabel('Picked up the other truck').fill('2026-12-08T15:30');
  await card.getByLabel('Where').fill('Sample City, NV');
  await card.getByRole('button', { name: 'Save truck change' }).click();
  // the log starts again at the new truck
  await expect(card.getByRole('heading', { name: /Mileage log · since Dec 8 · Sample City, NV/ })).toBeVisible();
  await expect(card).toContainText('Loaded 870 mi'); // only the loads picked up since the change count
  await page.reload();
  await openDataItem(page, 'Mileage log');
  await expect(page.locator('.truck-events')).toContainText('Sample City, NV');
  await expect(page.locator('.truck-events')).toContainText('Rental car to the new truck');
  await page.screenshot({ path: 'test-results/loads-truck-change-phone.png', fullPage: true });
});

test('the Map tab leaves the loads for the map, and ?map starts there', async ({ page }) => {
  await mockBot(page);
  await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  await boot(page, '/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await expect(weeksPage(page)).toBeHidden();
  await page.goto('/?debug&tab=money'); // the old Money address opens Weeks
  await expect(weeksPage(page)).toBeVisible();
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' }).click();
  await expect(weeksPage(page)).toBeHidden();
  await goTab(page, 'weeks');
  await expect(weeksPage(page)).toBeVisible();
});
