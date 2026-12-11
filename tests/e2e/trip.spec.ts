import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockMapNetwork, openSettings } from './helpers';

// Trip Part 3: recorded days from the Trip Logger phone — imported from the exported files, or read from the bot —
// saved in IndexedDB and drawn on the map. Synthetic fixtures (tests/fixtures/trip, scripts/make-trip-fixtures.mjs).
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const FX = 'tests/fixtures/trip/';
const fx = (n: string) => readFileSync(FX + n, 'utf8');
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };

async function boot(page: Page, opts: { loggedIn?: boolean; tab?: string } = {}): Promise<string[]> {
  const asked: string[] = [];
  await page.clock.install({ time: new Date('2026-12-11T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await page.route(`${API}/**`, (r) => {
    const u = new URL(r.request().url());
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    asked.push(u.pathname + u.search);
    const body = u.pathname.endsWith('/trip/days') ? fx('bot-days.json')
      : u.pathname.endsWith('/trip/object') ? fx(u.searchParams.get('key')!.includes('-b1') ? 'bot-object-1.json' : 'bot-object-2.json')
        : u.pathname.startsWith('/api/trip/day/') ? fx('bot-day-raw.json')
          : JSON.stringify({ loads: [] });
    return r.fulfill({ contentType: 'application/json', headers: cors, body });
  });
  if (opts.loggedIn) await page.addInitScript(() => localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' })));
  await page.goto(`/?debug${opts.tab ?? ''}`);
  return asked;
}
const settingsPage = (page: Page) => page.locator('.ns-page[data-page="settings"]');
/** Settings → Trip recorder → Recorded days (the pushed list). */
async function openFuel(page: Page): Promise<void> {
  await openSettings(page);
  await settingsPage(page).getByRole('button', { name: /^Recorded days/ }).click();
  await page.locator('.tr-card').waitFor({ state: 'visible' });
}
/** Imports through the Settings row's hidden file input. */
const importVia = (page: Page, files: string | string[]) => settingsPage(page).locator('input[type=file]').setInputFiles(files);
/** Features in the map's trip-track source, and the largest speed in them. */
const track = (page: Page) => page.evaluate(() => {
  const m = window.__map!;
  const f = m.querySourceFeatures('trip-track');
  const src = m.getSource('trip-track') as unknown as { _data?: { geojson?: { features: Array<{ properties: { mph: number } }> } } & { features?: Array<{ properties: { mph: number } }> } } | undefined;
  const data = src?._data?.geojson ?? src?._data;
  const feats = data?.features ?? [];
  return { rendered: f.length, count: feats.length, maxMph: Math.max(0, ...feats.map((x) => x.properties.mph)), layer: !!m.getLayer('trip-track') };
});

test('phone: import the exported CSVs, see the day, draw it on the map; it is still there after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await openSettings(page);
  await expect(settingsPage(page).getByRole('button', { name: /^Recorded days/ })).toContainText('None yet');
  await expect(settingsPage(page).getByRole('button', { name: /^Check the bot/ })).toBeHidden(); // not logged in
  await importVia(page, ['points', 'motion', 'events', 'vibration'].map((t) => `${FX}trip-2026-12-10-${t}.csv`));
  await expect(page.getByText('Imported 1 day.')).toBeVisible();
  await expect(settingsPage(page).getByRole('button', { name: /^Recorded days/ })).toContainText('1 day');
  await settingsPage(page).getByRole('button', { name: /^Recorded days/ }).click();
  const card = page.locator('.tr-card');
  await expect(card).toBeVisible();
  const day = card.getByRole('article', { name: 'Recorded day Thu, Dec 10' });
  await expect(day).toBeVisible();
  await expect(day).toContainText('368 GPS fixes');
  await expect(day).toContainText('Imported from files');
  await expect(day).toContainText('6.4 mi · 0.2 h recorded');
  await expect(card.getByRole('status')).toHaveText('Imported 1 day.');
  const box = await day.getByRole('button', { name: 'Show on map' }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: 'tests/e2e/shots/trip-recorded-phone.png' });

  await day.getByRole('button', { name: 'Show on map' }).click();
  await expect(page.locator('.ns-page[data-page="settings"]')).toBeHidden();
  await expect.poll(async () => (await track(page)).count).toBeGreaterThan(2);
  const t = await track(page);
  expect(t.layer).toBe(true);
  expect(t.maxMph).toBeGreaterThan(65);
  await page.waitForTimeout(1200); // fitBounds animation
  await page.screenshot({ path: 'tests/e2e/shots/trip-track-phone.png' });

  await page.reload();
  await openFuel(page);
  await expect(page.locator('.tr-card').getByRole('article', { name: 'Recorded day Thu, Dec 10' })).toBeVisible();
  await page.locator('.tr-card').getByRole('button', { name: 'Remove Thu, Dec 10 from this device' }).click();
  await expect(page.locator('.tr-card')).toContainText('No recorded days yet.');
});

test('the Share zip imports the same day', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await openSettings(page);
  await importVia(page, `${FX}trip-2026-12-10.zip`);
  await settingsPage(page).getByRole('button', { name: /^Recorded days/ }).click();
  await expect(page.locator('.tr-card').getByRole('article', { name: 'Recorded day Thu, Dec 10' })).toContainText('368 GPS fixes');
});

test('logged in on the rail (iPad): the bot\'s days are listed; Show on map reads the day as stored objects and saves it', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  const asked = await boot(page, { loggedIn: true, tab: '&tab=settings' });
  await settingsPage(page).getByRole('button', { name: /^Recorded days/ }).click();
  const card = page.locator('.tr-card');
  await expect(card).toBeVisible();
  const day = card.getByRole('article', { name: 'Recorded day Thu, Dec 10' });
  await expect(day).toContainText('On the bot');
  await expect(day).toContainText('6.5 mi');
  const dec9 = card.getByRole('article', { name: 'Recorded day Wed, Dec 9' });
  await expect(dec9).toBeVisible();
  await expect(dec9.getByRole('button', { name: 'Show on map' })).toHaveCount(0); // no GPS fixes that day
  expect(asked.some((a) => a.startsWith('/api/trip/days?tz='))).toBe(true);
  const axe = await new AxeBuilder({ page }).include('.tr-card').disableRules(['color-contrast']).analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({ path: 'tests/e2e/shots/trip-recorded-ipad.png' });

  await day.getByRole('button', { name: 'Show on map' }).click();
  await expect(page.locator('.ns-page[data-page="settings"]')).toBeHidden();
  await expect.poll(async () => (await track(page)).count).toBeGreaterThan(2);
  expect(asked.filter((a) => a.startsWith('/api/trip/object?key=')).length).toBe(2);
  expect(asked.some((a) => a.includes('/api/trip/day/2026-12-10?') && a.includes('raw=1') && a.includes('device=dev-1'))).toBe(true);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'tests/e2e/shots/trip-track-ipad.png' });

  // saved on this device now: shown again without asking the bot
  await openFuel(page);
  await expect(day).toContainText('Saved here · on the bot');
  const before = asked.length;
  await day.getByRole('button', { name: 'Show on map' }).click();
  await expect(page.locator('.ns-page[data-page="settings"]')).toBeHidden();
  expect(asked.slice(before).filter((a) => a.includes('/object')).length).toBe(0);
});
