import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, openDataItem, openTripSub, settled } from './helpers';

const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const LOAD = { id: 'LD-made-up-1', loadNo: 'MADE-1', broker: 'Made-up Freight', pickup: { when: '12-14-2026', address: 'Springfield, XX', zip: null, city: 'Springfield', state: 'XX' }, delivery: { when: '12-15-2026', address: 'Shelbyville, XX', zip: null, city: 'Shelbyville', state: 'XX' }, miles: { deadhead: 0, loaded: 300, total: 300 }, rate: 1500, weight: null, equipment: null, commodity: null };

test.skip(({ isMobile }) => !isMobile, 'phone forms: checked on the phone project');

const FILL = { id: 'F-made-up-0001', gallons: 90, pricePerGal: 3.4, totalUsd: 306, odometer: null, engineMinutes: null, when: new Date(Date.now() - 600_000).toISOString(), whenIsNow: false, location: { lat: 40, lng: -90, label: 'Made-up Truck Stop' }, addedAt: '2026-12-12T15:00:00.000Z' };

async function boot(page: Page, postStatus: () => number, fuelups: unknown[] = []): Promise<{ posts: unknown[] }> {
  const posts: unknown[] = [];
  await page.addInitScript(() => { localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'dev', value: 'made-up-test-token' })); });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route(`${BOT}/**`, (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (req.method() === 'POST') { posts.push({ url: req.url().replace(BOT, ''), body: req.postDataJSON() as unknown }); const s = postStatus(); return r.fulfill({ status: s, contentType: 'application/json', headers: cors, body: JSON.stringify(s < 300 ? { ok: true } : { message: 'Try later.' }) }); }
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [LOAD], fuelups }) });
  });
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  return { posts };
}
const sheet = (page: Page) => page.getByRole('dialog');

test('a fill-up is entered with Here, sent as the bot expects, and axe-clean', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 40.1, longitude: -90.2 });
  const t = await boot(page, () => 200);
  await page.goto('/?tab=weeks');
  await openDataItem(page, 'Fill-ups');
  await page.getByRole('button', { name: 'Fill up' }).click();
  await expect(sheet(page)).toBeVisible();
  const gauge = sheet(page).getByRole('slider', { name: /Fuel gauge before filling/ });
  await expect(gauge).toHaveAttribute('aria-valuetext', 'Not set');
  await gauge.fill('38');
  await expect(gauge).toHaveAttribute('aria-valuetext', '38%');
  await sheet(page).getByRole('button', { name: 'Clear' }).click();
  await expect(gauge).toHaveAttribute('aria-valuetext', 'Not set');
  await gauge.fill('30');
  await sheet(page).getByLabel('Gallons').fill('100.5');
  await sheet(page).getByLabel(/Price per gallon/).fill('3.5');
  await expect(sheet(page)).toContainText('Total $351.75');
  await settled(page);
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'tests/e2e/shots/entry-fuel-sheet.png' });
  const req = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/fuelups'));
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  // saved on the phone at once, with Undo; sent once the Undo window is over
  await expect(page.getByText('Fill-up saved')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  expect(t.posts).toHaveLength(0);
  const posted = (await req).postDataJSON() as Record<string, unknown>;
  expect(posted).toEqual({ id: expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/) as unknown, gaugePct: 30, gallons: 100.5, partial: false, pricePerGal: 3.5, odometer: null, engineMinutes: null, when: null, at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/) as unknown, place: { lat: 40.1, lng: -90.2 } });
  await expect.poll(() => t.posts.length).toBe(1);
});

test('a fill-up that cannot be sent shows "not sent yet" in the list', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 40.1, longitude: -90.2 });
  await boot(page, () => 503);
  await page.goto('/?tab=weeks');
  await openDataItem(page, 'Fill-ups');
  await page.getByRole('button', { name: 'Fill up' }).click();
  await sheet(page).getByLabel('Gallons').fill('80');
  await sheet(page).getByLabel(/Price per gallon/).fill('3.2');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.sync-chip').first()).toContainText('1 not sent yet');
  await expect(page.locator('.fp-fillups')).toContainText('not sent yet');
});

test('bad numbers are explained, and a failed "Here" asks for a city instead of losing the entry', async ({ page, context }) => {
  await context.clearPermissions();
  await boot(page, () => 200);
  await page.goto('/?tab=weeks');
  await openDataItem(page, 'Fill-ups');
  await page.getByRole('button', { name: 'Fill up' }).click();
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect(sheet(page)).toContainText('Gallons: a number like 112.4');
  await sheet(page).getByLabel('Gallons').fill('90');
  await sheet(page).getByLabel(/Price per gallon/).fill('3.3');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect(sheet(page)).toContainText('Type a city or ZIP', { timeout: 15_000 });
  await expect(sheet(page).getByLabel('Gallons')).toHaveValue('90');
  const req = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/fuelups'));
  await sheet(page).getByLabel('City or ZIP').fill('Springfield, XX');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  expect(((await req).postDataJSON() as { place: unknown }).place).toEqual({ text: 'Springfield, XX' });
});

test('the scale weight is entered from the trip and sent', async ({ page }) => {
  await boot(page, () => 200);
  await page.goto('/?tab=weeks&debug');
  await page.waitForFunction(() => Boolean(window.__outbox));
  await page.goto(`/?tab=weeks&trip=${encodeURIComponent(LOAD.id)}`);
  await openTripSub(page.locator(`.wk-trip[data-trip="${LOAD.id}"]`), 'load');
  const row = page.getByRole('button', { name: /Gross weight/ });
  await expect(row).toBeVisible();
  await row.click();
  await sheet(page).getByLabel(/What the scale showed/).fill('78,000');
  await expect(sheet(page)).toContainText('Load alone: 43,000 lb (truck and trailer 35,000 lb)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'tests/e2e/shots/entry-weight-sheet.png' });
  const req = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/weight'));
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  expect((await req).postDataJSON()).toEqual({ scaleLbs: 78000 });
});

test('a fill-up is deleted after a confirm, and stays gone', async ({ page }) => {
  await boot(page, () => 200, [FILL]);
  await page.goto('/?tab=weeks');
  await openDataItem(page, 'Fill-ups');
  await page.locator('.fp-fillups').getByRole('button', { name: /Made-up Truck Stop/ }).first().click();
  await sheet(page).getByRole('button', { name: 'Delete this fill-up' }).click();
  await expect(sheet(page)).toContainText('Delete this fill-up? You can undo it for a few seconds.');
  const req = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/fuelups/F-made-up-0001/delete'));
  await sheet(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await req;
  await expect(page.locator('.fp-fillups')).not.toContainText('Made-up Truck Stop');
});
