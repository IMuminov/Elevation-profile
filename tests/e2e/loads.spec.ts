import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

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
  await page.goto(path);
}

test('log in with Telegram, then the bot\'s loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const auths = await mockBot(page);
  await boot(page);
  const p = page.locator('.loads-page');
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible(); // the site opens on the loads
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
  await expect(card).toBeVisible();
  await p.getByRole('button', { name: 'Settings' }).click();
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Log out/ }).click();
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Log in with Telegram/ }).click();
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
  // a refused login asks to log in again
  await page.evaluate(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'x' })));
  await page.route(`${API}/loads`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await page.reload();
  await expect(p.getByRole('alert')).toContainText('Log in with Telegram again.');
});

const loggedIn = (page: Page) => page.addInitScript(() => { if (!sessionStorage.getItem('ep:seeded')) { sessionStorage.clear(); sessionStorage.setItem('ep:seeded', '1'); } localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })); });

test('weeks: gross on top, the Sat→Mon load in last week, LIVE pinned first, no-rate warning', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBot(page);
  await loggedIn(page);
  await boot(page);
  const p = page.locator('.loads-page');
  const weeks = p.locator('.week-card');
  await expect(weeks).toHaveCount(2);
  const thisWeek = weeks.nth(0);
  const lastWeek = weeks.nth(1);
  await expect(thisWeek.locator('.week-caption')).toHaveText('This week · Dec 7 – 13');
  await expect(thisWeek.locator('.week-gross')).toHaveText('$3,400Gross');
  await expect(thisWeek.locator('.week-net')).toContainText('Net'); // next to the gross; "—" until the fuel is known
  await expect(thisWeek.locator('.week-line')).toHaveText('2 loads · 1,650 mi');
  await expect(lastWeek.locator('.week-caption')).toHaveText('Last week · Nov 30 – Dec 6');
  await expect(lastWeek.locator('.week-gross')).toHaveText('$1,500Gross');
  await expect(lastWeek.locator('.week-wait')).toHaveText('1 load waiting for fuel · 1 load with no rate');
  // this week is open and its live load comes first; last week starts closed
  await expect(thisWeek.getByRole('article')).toHaveCount(2);
  await expect(thisWeek.getByRole('article').first()).toHaveAccessibleName(/^Live\. Jersey City/);
  await expect(thisWeek.locator('.load-live')).toHaveCount(1);
  await expect(thisWeek.locator('.load-live')).toHaveText('LIVE');
  await expect(lastWeek.locator('.load-live')).toHaveCount(0);
  await expect(lastWeek.getByRole('article')).toHaveCount(0);
  // open it: the Sat→Mon load is there (a Monday delivery of a Saturday pickup), the no-rate one says so
  await lastWeek.getByRole('button', { name: /Show/ }).click();
  await expect(lastWeek.getByRole('article')).toHaveCount(2);
  await expect(lastWeek.getByRole('article').first()).toContainText('Sat 8 AM → Mon 9 AM');
  await expect(lastWeek.getByRole('article').nth(1)).toContainText('No rate');
  // the open/closed choice survives a reload (same session)
  await page.reload();
  await expect(lastWeek.getByRole('article')).toHaveCount(2);
  await lastWeek.getByRole('button', { name: /Hide/ }).click();
  await expect(lastWeek.getByRole('article')).toHaveCount(0);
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
  const p = page.locator('.loads-page');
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

test('iPad: week list beside the selected load; the live load is selected first', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await mockBot(page);
  await loggedIn(page);
  await boot(page);
  const p = page.locator('.loads-page');
  const pane = p.getByRole('region', { name: 'Load detail' });
  await expect(pane).toContainText('Jersey City, NJ → Oak Creek, WI');
  await expect(pane.locator('.load-live')).toBeVisible();
  await expect(pane.locator('.stat-box')).toHaveCount(3); // Gross, Net (—), Miles (no fuel estimate yet)
  await expect(pane.locator('.load-stop')).toHaveCount(2); // pickup → delivery
  await expect(pane.locator('.load-more')).not.toHaveAttribute('open', ''); // the rest is folded under Details
  await expect(p.locator('.load-bar[aria-pressed="true"]')).toHaveCount(1);
  // selecting another load fills the pane and does not expand the row
  await p.getByRole('article').nth(1).getByRole('button').click();
  await expect(pane).toContainText('Dallas, TX → Atlanta, GA');
  await expect(pane.locator('.load-live')).toHaveCount(0);
  await expect(p.locator('.load-detail')).toHaveCount(0);
  await expect(pane.getByRole('button', { name: 'Open route on the map' })).toBeVisible();
  const col = await p.locator('.loads-list').boundingBox();
  expect(Math.round(col!.width)).toBe(440);
});

test('opened from the bot\'s button in Telegram: logged in with no extra step', async ({ page }) => {
  const auths = await mockBot(page);
  const init = 'user=%7B%22id%22%3A7%7D&auth_date=1765000000&hash=abc';
  await boot(page, `/?finance=1#tgWebAppData=${encodeURIComponent(init)}&tgWebAppVersion=8.0`);
  await expect(page.locator('.loads-page').getByRole('article', { name: /Jersey City, NJ to Oak Creek/ }).first()).toBeVisible();
  expect(auths.at(-1)).toBe(`tma ${init}`);
  expect(page.url()).not.toContain('tgWebAppData');
  expect(page.url()).not.toContain('finance=1');
});

test('loads page layout and accessibility on phone and iPad', async ({ page }) => {
  await mockBot(page);
  await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  await boot(page);
  const p = page.locator('.loads-page');
  await p.getByRole('button', { name: /Show Last week/ }).click();
  await p.getByRole('button', { name: 'Show the mileage log' }).click();
  await expect(p.getByRole('article')).toHaveCount(4);
  for (const [w, h, name] of [[390, 844, 'phone'], [1180, 820, 'ipad-landscape']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect(p.locator('.loads-split')).toHaveCount(w >= 600 ? 1 : 0);
    const small = await p.locator('button:visible, summary:visible').evaluateAll((els) =>
      els.filter((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5; }).map((e) => `${(e.textContent || e.tagName).slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    expect(small, `${name} small targets`).toEqual([]);
    await page.screenshot({ path: `test-results/loads-${name}.png` });
  }
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const res = await new AxeBuilder({ page }).include('.loads-page').withTags(['wcag2a', 'wcag2aa']).analyze();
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
  const card = page.locator('.loads-page').getByRole('region', { name: /Mileage log/ });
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
  await expect(page.locator('.mileage-row')).toHaveCount(2); // saved on the device
  await page.screenshot({ path: 'test-results/loads-mileage-phone.png', fullPage: true });
});

test('the Map tab leaves the loads for the map, and ?map starts there', async ({ page }) => {
  await mockBot(page);
  await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  await boot(page, '/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await expect(page.locator('.loads-page')).toBeHidden();
  await page.goto('/?debug&tab=loads');
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' }).click();
  await expect(page.locator('.loads-page')).toBeHidden();
});
