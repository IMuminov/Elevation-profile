import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, tripsView, weeksPage } from './helpers';

const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';

const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';

async function boot(page: Page, path: string) {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${BOT}/**`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(path);
}

/** A made-up Android app: answers the bridge and records what it was asked. */
async function installFakeApp(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript((more) => {
    const calls: { method: string; params?: Record<string, unknown> }[] = [];
    (window as unknown as { __nativeCalls: typeof calls }).__nativeCalls = calls;
    const answers: Record<string, unknown> = {
      'app.info': { versionCode: 105, versionName: '0.5.5', bridge: 1, methods: ['app.info', 'app.ready', 'file.save', 'recorder.open', 'recorder.status', 'screen.keepAwake'] },
      'app.ready': {},
      'recorder.status': { running: true, recording: true, pendingRows: 12, storedToday: 100, lastFixAt: null, lastUploadAt: null, mode: 'POWER' },
      'recorder.open': {},
      'screen.keepAwake': {},
      'file.save': { where: 'Downloads/Elevation/route.gpx' },
      ...more,
    };
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage(text: string) {
        const m = JSON.parse(text) as { id: number; method: string; params?: Record<string, unknown> };
        calls.push({ method: m.method, params: m.params });
        setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, ok: true, result: answers[m.method] ?? {} }) }), 0);
      },
    };
    (window as unknown as { ElevationNative: typeof port }).ElevationNative = port;
  }, extra);
}

test('in the app: This phone group, and Export GPX saves through the app', async ({ page }) => {
  await installFakeApp(page);
  await boot(page, '/?tab=settings');
  const pg = page.locator('.ns-page[data-page="settings"]');
  await expect(pg.getByRole('heading', { name: 'This phone' })).toBeVisible();
  await expect(pg.getByRole('button', { name: /Trip recorder/ })).toContainText('Recording · 12 rows not sent yet');
  await expect(pg.getByText('0.5.5')).toBeVisible();
  await pg.getByRole('button', { name: /Trip recorder/ }).click();
  const calls = () => page.evaluate(() => (window as unknown as { __nativeCalls: { method: string }[] }).__nativeCalls.map((c) => c.method));
  await expect.poll(calls).toContain('recorder.open');
});

test('in the app: Export GPX calls file.save with a .gpx name and starts no download', async ({ page }) => {
  await installFakeApp(page);
  await boot(page, `/?map&debug&r=${ROUTE}`);
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  await expect(page.locator('.rp-route')).toHaveCount(2, { timeout: 15_000 });
  await showMode(page, 'route');
  await page.getByRole('button', { name: 'Export GPX' }).click();
  const name = () => page.evaluate(() => (window as unknown as { __nativeCalls: { method: string; params?: { name?: string } }[] }).__nativeCalls.find((c) => c.method === 'file.save')?.params?.name);
  await expect.poll(name).toMatch(/\.gpx$/);
  expect(downloaded).toBe(false);
  await expect(page.getByText(/Saved to Downloads\/Elevation\/route\.gpx/)).toBeVisible();
});

test('in a browser: no This phone group', async ({ page }) => {
  await boot(page, '/?tab=settings');
  const pg = page.locator('.ns-page[data-page="settings"]');
  await expect(pg.getByRole('heading', { name: 'Fuel model' })).toBeVisible();
  await expect(pg.getByRole('heading', { name: 'This phone' })).toHaveCount(0);
});

test('in the app: recorded days are read from the phone with the bot down, and the day opens on the map', async ({ page }) => {
  const fx = (n: string): unknown => JSON.parse(readFileSync(`tests/fixtures/trip/${n}`, 'utf8')) as unknown;
  const info = { versionCode: 106, versionName: '0.5.6', bridge: 1, methods: ['app.info', 'app.ready', 'trip.days', 'trip.day'] };
  await installFakeApp(page, { 'app.info': info, 'trip.days': fx('native-days.json'), 'trip.day': fx('native-day.json') });
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, '/?debug');
  await tripsView(page, 'Recorded');
  const pg = weeksPage(page);
  await expect(pg.getByRole('button', { name: /^Check the bot Read/ })).toBeVisible(); // in the app, with no bot login
  const card = page.locator('.tr-card');
  const day = card.getByRole('article', { name: 'Recorded day Thu, Dec 10' });
  await expect(day).toContainText('On this phone');
  await day.getByRole('button', { name: 'Show on map' }).click();
  await expect(pg).toBeHidden();
  const calls = await page.evaluate(() => (window as unknown as { __nativeCalls: { method: string }[] }).__nativeCalls.map((c) => c.method));
  expect(calls).toContain('trip.day');
  // saved here now: listed as the phone's day, opened again without asking the app for the day
  await tripsView(page, 'Recorded');
  await expect(day).toContainText('Saved here · on this phone');
});
