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
/** Settings → Back up settings: the screen with Save and Load. */
async function backupScreen(page: Page) {
  await settings(page).getByRole('button', { name: /^Back up settings/ }).click();
  const layer = settings(page).locator('.ns-layer').last();
  await layer.getByRole('button', { name: /Save settings to a file/ }).waitFor();
  return layer;
}

test('Save settings: the file has the truck settings and never the login', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('ep:truck:settings:v1', '{"made":"up"}');
    localStorage.setItem('ep:appearance', 'dark');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'dev', value: 'NOT-FOR-THE-FILE' }));
  });
  await boot(page);
  await page.goto('/?tab=settings');
  const screen = await backupScreen(page);
  await screen.getByRole('button', { name: /Save settings to a file/ }).click();
  // it asks first; Cancel saves nothing
  await expect(page.getByRole('dialog', { name: 'Save settings to a file?' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Save file' }).click();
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
  await page.evaluate(() => localStorage.setItem('ep:appearance', 'light'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await backupScreen(page);
  const body = JSON.stringify({ format: 'elevation-device-backup', version: 1, madeAt: '2026-12-01T10:00:00Z', items: { 'ep:appearance': 'dark' } });
  await settings(page).locator('input[type="file"]').setInputFiles({ name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(body) });
  await expect(page.getByRole('dialog')).toContainText('from Dec 1, 2026');
  await expect(page.getByRole('dialog')).toContainText('Your loads and fill-ups are not affected');
  await page.getByRole('button', { name: 'Replace settings' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('Load settings: a wrong file gives a message and changes nothing', async ({ page }) => {
  await boot(page);
  await page.goto('/?tab=settings');
  await backupScreen(page);
  await settings(page).locator('input[type="file"]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
  await expect(page.getByText('That is not a settings file from this app.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Export all data: a row of Settings, after a confirm, saves a zip with the guide, the settings and the databases, never the login', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ep:truck:settings:v1', '{"made":"up"}');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'dev', value: 'NOT-FOR-THE-FILE' }));
  });
  await boot(page);
  await page.goto('/?tab=settings');
  await settings(page).getByRole('button', { name: /Export all data/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export all data?' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Export', exact: true }).click();
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/^elevation-data-\d{4}-\d{2}-\d{2}-\d{4}\.zip$/);
  const bytes = new Uint8Array(await (await import('node:fs/promises')).readFile((await d.path())!));
  const { unzip } = await import('../../src/trip/zip');
  const { inflateRawSync } = await import('node:zlib');
  const files = await unzip(bytes, () => true, async (b) => new Uint8Array(inflateRawSync(b)));
  const names = [...files.keys()];
  expect(names.slice(0, 3)).toEqual(['README.md', 'manifest.json', 'device/local-storage.json']);
  expect(names.some((n) => n.startsWith('device/indexeddb/'))).toBe(true);
  const all = [...files.values()].map((b) => new TextDecoder().decode(b)).join('\n');
  expect(all).toContain('"ep:truck:settings:v1"');
  expect(all).not.toContain('NOT-FOR-THE-FILE');
});
