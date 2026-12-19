import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, weeksPage } from './helpers';

const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const FILL = { id: 'F-made-up-1', gallons: 100.5, pricePerGal: 3.5 };

async function boot(page: Page, postStatus: () => number): Promise<{ posts: () => number }> {
  let posts = 0;
  await page.addInitScript(() => { localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'dev', value: 'made-up-test-token' })); });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route(`${BOT}/**`, (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (req.method() === 'POST') { posts++; const s = postStatus(); return r.fulfill({ status: s, contentType: 'application/json', headers: cors, body: JSON.stringify(s < 300 ? { ok: true } : { message: 'Try later.' }) }); }
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [], fuelups: [] }) });
  });
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  return { posts: () => posts };
}
const add = (page: Page) => page.evaluate((f) => window.__outbox?.add('fuelup.add', '/fuelups', f), FILL);

test('a change that cannot be sent stays, is listed, and survives a reload', async ({ page }) => {
  await boot(page, () => 503);
  await page.goto('/?tab=weeks&debug');
  await expect(weeksPage(page)).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__outbox));
  await add(page);
  const chip = weeksPage(page).locator('.sync-chip');
  await expect(chip).toContainText('1 not sent yet');
  await page.reload();
  await expect(weeksPage(page).locator('.sync-chip')).toContainText('1 not sent yet');
  await weeksPage(page).locator('.sync-chip').click();
  await expect(page.getByRole('dialog')).toContainText('Fill-up 100.5 gal');
});

test('when the bot answers, the change leaves the queue', async ({ page }) => {
  let status = 503;
  const t = await boot(page, () => status);
  await page.goto('/?tab=weeks&debug');
  await page.waitForFunction(() => Boolean(window.__outbox));
  await add(page);
  await expect(weeksPage(page).locator('.sync-chip')).toContainText('1 not sent yet');
  status = 200;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(weeksPage(page).locator('.sync-chip')).toBeHidden();
  expect(t.posts()).toBeGreaterThan(1);
});

test('a change the bot refuses is shown as not saved, with Try again and Discard', async ({ page }) => {
  await boot(page, () => 400);
  await page.goto('/?tab=weeks&debug');
  await page.waitForFunction(() => Boolean(window.__outbox));
  await add(page);
  const chip = weeksPage(page).locator('.sync-chip');
  await expect(chip).toContainText('1 could not be saved');
  await chip.click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(chip).toBeHidden();
});

test('logging out asks first when changes are waiting', async ({ page }) => {
  await boot(page, () => 503);
  await page.goto('/?tab=weeks&debug');
  await page.waitForFunction(() => Boolean(window.__outbox));
  await add(page);
  await expect(weeksPage(page).locator('.sync-chip')).toContainText('1 not sent yet');
  await page.goto('/?tab=settings&debug');
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Load-board bot/ }).click();
  await page.getByRole('dialog', { name: 'Log out?' }).getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('dialog')).toContainText('1 change was not sent yet. Log out anyway?');
  await page.getByRole('button', { name: 'Log out anyway' }).click();
  await expect(page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Load-board bot/ })).toContainText('Log in');
});
