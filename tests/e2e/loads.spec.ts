import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { gotoAddress, mockGeocodeAndRoute, mockMapNetwork, goTab } from './helpers';

// The Finance button on GitHub Pages: the loads from the Telegram load-board bot, after a Telegram login.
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
  await gotoAddress(page, path);
}

test('log in with Telegram, then the bot\'s loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const auths = await mockBot(page);
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1')); // the live load starts navigation after the reload; its safety notice would cover the page
  await boot(page);
  const p = page.locator('.ns-page[data-page="money"]');
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible(); // the old Loads address opens Money, which holds the login
  await p.getByRole('button', { name: 'Log in as @my_loads_bot' }).click();
  const card = p.getByRole('article', { name: 'Live. Jersey City, NJ to Oak Creek, WI' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('$2,400');
  // tap the row for the rest of the load
  await card.getByRole('button').click();
  await expect(card).toContainText('Pickup: 12-08-2026 08:00 — 100 TEST RD JERSEY CITY, NJ 07097');
  await expect(card).toContainText('Load MADE-LOAD-1 · MADE-UP FREIGHT');
  expect(auths.at(-1)).toMatch(/^tg [\w-]+$/);
  // stays logged in after a reload; Log out (on Settings → Account) returns to the login
  await page.reload();
  await goTab(page, 'money'); // a reload of ?tab=money opens Weeks now (Part 6)
  await expect(card).toBeVisible();
  await p.getByRole('button', { name: 'Settings' }).click();
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Log out/ }).click();
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Log in with Telegram/ }).click();
  // the login is on Weeks now (Part 6)
  await expect(page.locator('.ns-page[data-page="weeks"]').getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
  await goTab(page, 'money');
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
  // a refused login asks to log in again
  await page.evaluate(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'x' })));
  await page.route(`${API}/loads`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await page.reload();
  await goTab(page, 'money'); // a reload of ?tab=money opens Weeks now (Part 6)
  await expect(p.getByRole('alert')).toContainText('Log in with Telegram again.');
});

const loggedIn = (page: Page) => page.addInitScript(() => { if (!sessionStorage.getItem('ep:seeded')) { sessionStorage.clear(); sessionStorage.setItem('ep:seeded', '1'); } localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })); });

test('Money · Week: the week\'s loads with LIVE first, the Sat→Mon load in last week, the no-rate load says so', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await loggedIn(page);
  await boot(page);
  const p = page.locator('.ns-page[data-page="money"]');
  const label = p.locator('.ns-stepper-label');
  await expect(label).toHaveText('This weekDec 7 – 13');
  await expect(p.locator('.ns-hero')).toContainText('from $3,400 gross · 2 loads');
  // the live load comes first
  await expect(p.getByRole('article')).toHaveCount(2);
  await expect(p.getByRole('article').first()).toHaveAccessibleName(/^Live\. Jersey City/);
  await expect(p.locator('.load-live')).toHaveText('LIVE');
  // last week: the Sat→Mon load is there (a Monday delivery of a Saturday pickup), the no-rate one says so
  await p.getByRole('button', { name: 'Older week' }).click();
  await expect(label).toHaveText('Last weekNov 30 – Dec 6');
  await expect(p.locator('.ns-hero')).toContainText('1 load waiting for fuel · 1 load with no rate');
  await expect(p.locator('.load-live')).toHaveCount(0);
  await expect(p.getByRole('article')).toHaveCount(2);
  await expect(p.getByRole('article').first()).toContainText('Sat 8 AM → Mon 9 AM');
  await expect(p.getByRole('article').nth(1)).toContainText('No rate');
  await p.getByRole('button', { name: 'Newer week' }).click();
  await expect(p.locator('.load-live')).toHaveCount(1);
  // the live badge goes when the delivery time passes
  // +35 h = Fri 02:00Z: the live load's delivery (Thu 18:00 Wisconsin) is over and the next pickup (Fri 00:00 Dallas) has not started
  await page.clock.fastForward('35:00:00');
  await page.clock.runFor(31_000);
  await expect(p.locator('.load-live')).toHaveCount(0, { timeout: 40_000 });
});

test('phone: tapping a load expands it, one at a time, with Show route on map', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await loggedIn(page);
  await boot(page);
  const p = page.locator('.ns-page[data-page="money"]');
  const [live, next] = [p.getByRole('article').nth(0), p.getByRole('article').nth(1)];
  await live.getByRole('button').first().click();
  await expect(live.locator('.stat-box').first()).toContainText('Gross');
  await expect(live.locator('.stat-box').nth(1)).toContainText('Net');
  await expect(live.locator('.load-net')).toHaveText('net —'); // no fuel figure yet
  await expect(live.getByRole('button', { name: 'Show route on map' })).toBeVisible();
  await next.getByRole('button').first().click();
  await expect(live.getByRole('button', { name: 'Show route on map' })).toBeHidden();
  await expect(next.getByRole('button', { name: 'Show route on map' })).toBeVisible();
  await next.getByRole('button', { name: 'Show route on map' }).click();
  await expect(page).toHaveURL(/tab=map/);
  await expect(p).toBeHidden();
  await page.waitForFunction(() => (window.__store?.get().waypoints.length ?? 0) === 2);
  expect(await page.evaluate(() => window.__store!.get().routeSource)).toEqual({ kind: 'load', loadId: 'T2' });
});

test('iPad: the weeks beside the week; a load opens in place and its Receipt opens the gross-to-net sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await mockBot(page);
  await loggedIn(page);
  await boot(page);
  const p = page.locator('.ns-page[data-page="money"]');
  await expect(p.getByRole('group', { name: 'Weeks' }).locator('.ns-row[aria-current="true"]')).toContainText('This week');
  const live = p.getByRole('article').first();
  await expect(live.locator('.load-live')).toBeVisible();
  await live.getByRole('button').first().click();
  await expect(live.locator('.stat-box')).toHaveCount(3); // Gross, Net (—), Miles (no fuel estimate yet)
  await expect(live.locator('.load-stop')).toHaveCount(2); // pickup → delivery
  await expect(live.locator('.load-more')).not.toHaveAttribute('open', ''); // the rest is folded under Details
  await live.getByRole('button', { name: 'Receipt' }).click();
  const sheet = page.getByRole('dialog', { name: /Jersey City, NJ → Oak Creek, WI/ });
  await expect(sheet).toContainText('Gross');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(live.getByRole('button', { name: 'Show route on map' })).toBeVisible(); // still open under the sheet
  // tapping it again closes it
  await live.getByRole('button').first().click();
  await expect(live.getByRole('button', { name: 'Show route on map' })).toBeHidden();
});

test('opened from the bot\'s button in Telegram: logged in with no extra step', async ({ page }) => {
  const auths = await mockBot(page);
  const init = 'user=%7B%22id%22%3A7%7D&auth_date=1765000000&hash=abc';
  await boot(page, `/?finance=1#tgWebAppData=${encodeURIComponent(init)}&tgWebAppVersion=8.0`);
  // the login link opens Weeks now (Part 6); the loads it read are on the old Money page too
  await expect(page.locator('.ns-page[data-page="weeks"]')).toBeVisible();
  await expect(page.locator('.ns-page[data-page="weeks"] .wk-hero').first()).toBeVisible();
  await goTab(page, 'money');
  await expect(page.locator('.ns-page[data-page="money"]').getByRole('article', { name: /Jersey City, NJ to Oak Creek/ }).first()).toBeVisible();
  expect(auths.at(-1)).toBe(`tma ${init}`);
  expect(page.url()).not.toContain('tgWebAppData');
  expect(page.url()).not.toContain('finance=1');
});

test('Money layout and accessibility with a load open, on phone and iPad', async ({ page }) => {
  await mockBot(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1');
  });
  await boot(page);
  const p = page.locator('.ns-page[data-page="money"]');
  await p.getByRole('article').first().getByRole('button').first().click();
  await p.getByRole('article').first().locator('.load-more > summary').click();
  for (const [w, h, name] of [[390, 844, 'phone'], [1180, 820, 'ipad-landscape']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect(p.getByRole('group', { name: 'Weeks' })).toHaveCount(w >= 600 ? 1 : 0);
    await expect(p.getByRole('article').first().getByRole('button', { name: 'Show route on map' })).toBeVisible(); // the open load survives the redraw
    const small = await p.locator('button:visible, summary:visible').evaluateAll((els) =>
      els.filter((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5; }).map((e) => `${(e.textContent || e.tagName).slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    expect(small, `${name} small targets`).toEqual([]);
    await page.screenshot({ path: `test-results/money-loads-${name}.png` });
  }
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const res = await new AxeBuilder({ page }).include('.ns-page[data-page="money"]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(res.violations.map((v) => `${theme} ${v.id}: ${v.nodes[0]?.html.slice(0, 80)}`)).toEqual([]);
  }
});

test('mileage log: miles since pickup, loaded miles of the loads since then, the rest is deadhead + personal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1'); // the live load starts navigation; its safety notice would cover the page
  });
  await boot(page);
  await page.locator('.ns-page[data-page="money"]').getByRole('tab', { name: 'Month' }).click(); // the mileage log is under the months
  const card = page.locator('.ns-page[data-page="money"]').getByRole('region', { name: /Mileage log/ });
  // the seed reading (12/11, 6,246.9 mi since the 12/03 Allentown pickup); SATMON (780) is the only load delivered by then
  // whose pickup is on/after Dec 3 apart from LIVE (870, delivered 12/10); NEXT is delivered 12/12: not counted yet
  await expect(card).toContainText('6,246.9 mi');
  await expect(card).toContainText('Loaded 1,650 mi');
  await expect(card).toContainText('Deadhead + personal 4,597 mi');
  await card.getByRole('button', { name: 'Show the mileage log' }).click();
  await expect(card).toContainText('Not counted yet');
  await card.getByLabel('Miles since pickup').fill('5000');
  await card.getByLabel('Date').fill('2026-12-09');
  await card.getByRole('button', { name: 'Save reading' }).click();
  await expect(card.locator('.mileage-row')).toHaveCount(2);
  await expect(card).toContainText('since the reading before: 1,246.9 mi driven');
  await card.getByLabel('Date').fill('2026-12-09');
  await card.getByLabel('Miles since pickup').fill('7000');
  await card.getByRole('button', { name: 'Save reading' }).click();
  await expect(card.getByRole('alert')).toContainText('More than the 2026-12-11 reading');
  await page.reload();
  await goTab(page, 'money'); // a reload of ?tab=money opens Weeks now (Part 6)
  await expect(page.locator('.mileage-row')).toHaveCount(2); // saved on the device
  await page.screenshot({ path: 'test-results/loads-mileage-phone.png', fullPage: true });
});

test('the Map tab leaves the loads for the map, and ?map starts there', async ({ page }) => {
  await mockBot(page);
  await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  await boot(page, '/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await expect(page.locator('.ns-page[data-page="money"]')).toBeHidden();
  await page.goto('/?debug&tab=money');
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' }).click();
  await expect(page.locator('.ns-page[data-page="money"]')).toBeHidden();
});
