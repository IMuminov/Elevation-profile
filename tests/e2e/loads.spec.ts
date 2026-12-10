import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

// The Finance button on GitHub Pages: the loads from the Telegram load-board bot, after a Telegram login.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const LOAD = {
  id: 'MADE-LOAD-1', loadNo: 'MADE-LOAD-1', broker: 'MADE-UP FREIGHT', rate: 2400, weight: null, equipment: null, commodity: null,
  pickup: { when: '12-06-2026 asap', address: '100 TEST RD JERSEY CITY, NJ 07097', zip: '07097' },
  delivery: { when: '12-06-2026 18:30', address: '500 E SAMPLE AVE OAK CREEK, WI 53154', zip: '53154' },
  miles: { deadhead: 0, loaded: 870, total: 870 }, text: 'Broker: MADE-UP FREIGHT\nLoad# MADE-LOAD-1', addedAt: '2026-12-10T15:00:00Z', updatedAt: '2026-12-10T15:00:00Z',
};

async function mockBot(page: Page): Promise<string[]> {
  const auths: string[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/bot')) return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ username: 'my_loads_bot' }) });
    const auth = r.request().headers()['authorization'] ?? '';
    auths.push(auth);
    if (!auth.startsWith('tg ') && !auth.startsWith('tma ')) return r.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: JSON.stringify({ message: 'Log in with Telegram again.' }) });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [LOAD] }) });
  });
  // Telegram's login button script: a stand-in that "logs in" when clicked
  await page.route('https://telegram.org/js/telegram-widget.js**', (r) => r.fulfill({ contentType: 'text/javascript', body: `(() => {
    const s = document.currentScript; const b = document.createElement('button'); b.textContent = 'Log in as @' + s.dataset.telegramLogin;
    b.style.minHeight = '44px'; b.onclick = () => window.epTelegramAuth({ id: 7, first_name: 'J', auth_date: 1765000000, hash: 'abc' }); s.after(b); })();` }));
  return auths;
}

async function boot(page: Page, path = '/?debug') {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(path);
}

test('Finance on the public site: log in with Telegram, then the bot\'s loads as plain text', async ({ page }) => {
  const auths = await mockBot(page);
  await boot(page);
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.getByRole('button', { name: 'Finance' }).click();
  const p = page.locator('.loads-page');
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
  await p.getByRole('button', { name: 'Log in as @my_loads_bot' }).click();
  const card = p.getByRole('article', { name: 'Load MADE-LOAD-1 · MADE-UP FREIGHT' });
  await expect(card).toContainText('Pickup: 12-06-2026 asap — 100 TEST RD JERSEY CITY, NJ 07097');
  await expect(card).toContainText('Delivery: 12-06-2026 18:30 — 500 E SAMPLE AVE OAK CREEK, WI 53154');
  await expect(card).toContainText('Miles: 870 mi (loaded 870)');
  await expect(card).toContainText('Rate: $2,400');
  expect(auths.at(-1)).toMatch(/^tg [\w-]+$/);
  // stays logged in after a reload; Log out returns to the login
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.getByRole('button', { name: 'Finance' }).click();
  await expect(card).toBeVisible();
  await p.getByRole('button', { name: 'Log out' }).click();
  await expect(p.getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible();
  // a refused login asks to log in again
  await page.evaluate(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'x' })));
  await page.route(`${API}/loads`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await p.getByRole('button', { name: '← Map' }).click();
  await page.getByRole('button', { name: 'Finance' }).click();
  await expect(p.getByRole('alert')).toContainText('Log in with Telegram again.');
});

test('opened from the bot\'s button in Telegram: logged in with no extra step', async ({ page }) => {
  const auths = await mockBot(page);
  const init = 'user=%7B%22id%22%3A7%7D&auth_date=1765000000&hash=abc';
  await boot(page, `/?finance=1#tgWebAppData=${encodeURIComponent(init)}&tgWebAppVersion=8.0`);
  await expect(page.locator('.loads-page').getByRole('article', { name: /Load MADE-LOAD-1/ })).toBeVisible();
  expect(auths.at(-1)).toBe(`tma ${init}`);
  expect(page.url()).not.toContain('tgWebAppData');
  expect(page.url()).not.toContain('finance=1');
});

test('loads page layout and accessibility on phone and iPad', async ({ page }) => {
  await mockBot(page);
  await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  await boot(page);
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await page.getByRole('button', { name: 'Finance' }).click();
  const p = page.locator('.loads-page');
  await expect(p.getByRole('article')).toHaveCount(1);
  for (const [w, h, name] of [[390, 844, 'phone'], [1180, 820, 'ipad-landscape']] as const) {
    await page.setViewportSize({ width: w, height: h });
    const small = await p.locator('button:visible, summary:visible').evaluateAll((els) =>
      els.filter((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5; }).map((e) => (e.textContent || e.tagName).slice(0, 30)));
    expect(small, `${name} small targets`).toEqual([]);
    await page.screenshot({ path: `test-results/loads-${name}.png` });
  }
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const res = await new AxeBuilder({ page }).include('.loads-page').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(res.violations.map((v) => `${theme} ${v.id}: ${v.nodes[0]?.html.slice(0, 80)}`)).toEqual([]);
  }
});
