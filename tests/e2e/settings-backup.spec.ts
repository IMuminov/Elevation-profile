import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';

async function boot(page: Page) {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${BOT}/**`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in again.' }) }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
}
const settings = (page: Page) => page.locator('.ns-page[data-page="settings"]');

test('Save settings: the file has the truck settings and never the login', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('ep:truck:settings:v1', '{"made":"up"}');
    localStorage.setItem('ep:theme', 'dark');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'dev', value: 'NOT-FOR-THE-FILE' }));
  });
  await boot(page);
  await page.goto('/?tab=settings');
  const download = page.waitForEvent('download');
  await settings(page).getByRole('button', { name: /Save settings to a file/ }).click();
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/^elevation-settings-\d{4}-\d{2}-\d{2}\.json$/);
  const text = await (await import('node:fs/promises')).readFile((await d.path())!, 'utf8');
  const file = JSON.parse(text) as { format: string; items: Record<string, string> };
  expect(file.format).toBe('elevation-device-backup');
  expect(file.items['ep:truck:settings:v1']).toBe('{"made":"up"}');
  expect(Object.keys(file.items)).not.toContain('ep:loads-auth');
  expect(text).not.toContain('NOT-FOR-THE-FILE');
});

test('Load settings: confirm, then the page reloads with the file’s settings', async ({ page }) => {
  await boot(page);
  await page.goto('/?tab=settings');
  await page.evaluate(() => localStorage.setItem('ep:theme', 'light'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const body = JSON.stringify({ format: 'elevation-device-backup', version: 1, madeAt: '2026-12-01T10:00:00Z', items: { 'ep:theme': 'dark' } });
  await settings(page).locator('input[type="file"]').setInputFiles({ name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(body) });
  await expect(page.getByRole('dialog')).toContainText('from Dec 1, 2026');
  await expect(page.getByRole('dialog')).toContainText('Your loads and fill-ups are not affected');
  await page.getByRole('button', { name: 'Replace settings' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('Load settings: a wrong file gives a message and changes nothing', async ({ page }) => {
  await boot(page);
  await page.goto('/?tab=settings');
  await settings(page).locator('input[type="file"]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
  await expect(page.getByText('That is not a settings file from this app.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
