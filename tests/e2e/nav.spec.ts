import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';

async function boot(page: Page, path: string) {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${BOT}/**`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(path);
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Pages' });
const money = (page: Page) => page.locator('.ns-page[data-page="money"]');
const trips = (page: Page) => page.locator('.ns-page[data-page="trips"]');

const weeks = (page: Page) => page.locator('.ns-page[data-page="weeks"]');

test('opens on Today; each tab shows its page and the address; Back and reload keep the tab', async ({ page }) => {
  await boot(page, '/?debug');
  await expect(page.locator('.ns-page[data-page="today"]')).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  await nav(page).getByRole('link', { name: 'Weeks' }).click();
  await expect(weeks(page)).toBeVisible();
  await expect(page).toHaveURL(/tab=weeks/);

  await nav(page).getByRole('link', { name: 'Map' }).click();
  await expect(weeks(page)).toBeHidden();
  await expect(page).toHaveURL(/tab=map/);
  await expect(page.locator('#ui-root')).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');

  await nav(page).getByRole('link', { name: 'Today' }).click();
  await expect(page).not.toHaveURL(/tab=/); // Today is the default page: its address has no tab
  await expect(page.locator('#ui-root')).toBeHidden();

  await page.goBack();
  await expect(page).toHaveURL(/tab=map/);
  await expect(page.locator('#ui-root')).toBeVisible();
  await page.goBack();
  await expect(weeks(page)).toBeVisible();

  await page.reload();
  await expect(weeks(page)).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Weeks' })).toHaveAttribute('aria-current', 'page');
  // the old Trips and Money pages are off the bar (Weeks Part 6)
  await expect(nav(page).getByRole('link', { name: 'Money' })).toHaveCount(0);
  await expect(nav(page).getByRole('link', { name: 'Trips' })).toHaveCount(0);
});

test('addresses of the old tabs open Weeks', async ({ page }) => {
  for (const tab of ['loads', 'finance', 'fuel', 'trips', 'money']) {
    await boot(page, `/?debug&tab=${tab}`);
    await expect(weeks(page)).toBeVisible();
    await expect(page).toHaveURL(/tab=weeks/);
    await expect(money(page)).toHaveCount(0); // the old pages are gone (Part 12)
    await expect(trips(page)).toHaveCount(0);
  }
  await page.goto('/?debug&tab=elevation');
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => window.__store?.get().mapMode)).toBe('elevation');
});

test('a shared route link (r=) opens the Map, and the map keeps its size while another page is shown', async ({ page }) => {
  await boot(page, '/?debug&r=-74.17240,40.73570;-87.90650,43.03500');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await expect(weeks(page)).toBeHidden();
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready'); // the chart band settles its height first
  // the chart sits in a band under the map on wider screens; a phone's map has none
  if (!(await page.evaluate(() => 'compact' in document.documentElement.dataset))) await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  const before = await page.locator('#map').boundingBox();
  await nav(page).getByRole('link', { name: 'Weeks' }).click();
  await expect(weeks(page)).toBeVisible();
  await page.reload();
  await expect(weeks(page)).toBeVisible(); // tab=weeks is kept although the address has a route
  const hidden = await page.locator('#map').boundingBox();
  expect(hidden?.width).toBeGreaterThan(100);
  await nav(page).getByRole('link', { name: 'Map' }).click();
  // the reload rebuilt the route and its profile: the chart band under the map settles its height once that is done
  await expect.poll(async () => (await page.locator('#map').boundingBox())?.height, { timeout: 20_000 }).toBe(before?.height);
  const after = await page.locator('#map').boundingBox();
  expect(after?.width).toBe(before?.width);
});

test('one floating pill, centred at the bottom, on a tablet and a phone alike', async ({ page }) => {
  await boot(page, '/?debug&tab=weeks');
  const pill = page.locator('.nav-shell');
  for (const [w, hgt] of [[1032, 1376], [1194, 834], [390, 844], [360, 780]] as const) {
    await page.setViewportSize({ width: w, height: hgt });
    // the layout follows the resize a frame later
    await expect.poll(async () => (await pill.boundingBox())?.y ?? 0).toBeGreaterThan(hgt - 90);
    const box = (await pill.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - w / 2)).toBeLessThan(2);
    expect(box.height).toBe(62);
    // the page under it is the whole width: no rail
    expect((await weeks(page).boundingBox())!.x).toBe(0);
    // Today · Weeks · Log · Map (Settings opens from the gear), labels on one line, each a 44 px target or more
    await expect(nav(page).getByRole('link')).toHaveText(['Today', 'Weeks', 'Log', 'Map']);
    await expect(nav(page).getByRole('link', { name: 'Settings' })).toBeHidden();
    for (const l of await nav(page).locator('.nav-item:visible').all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    for (const l of await nav(page).locator('.nav-item:visible .nav-label').all()) expect((await l.boundingBox())!.height).toBeLessThan(16);
  }
});
