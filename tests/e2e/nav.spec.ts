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
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready'); // the strip settles its height first
  // the strip shows beside the map on wider screens; phones have none
  if (!(await page.evaluate(() => 'compact' in document.documentElement.dataset))) await expect(page.locator('.stats-strip')).toBeVisible();
  const before = await page.locator('#map').boundingBox();
  await nav(page).getByRole('link', { name: 'Weeks' }).click();
  await expect(weeks(page)).toBeVisible();
  await page.reload();
  await expect(weeks(page)).toBeVisible(); // tab=weeks is kept although the address has a route
  const hidden = await page.locator('#map').boundingBox();
  expect(hidden?.width).toBeGreaterThan(100);
  await nav(page).getByRole('link', { name: 'Map' }).click();
  // the reload rebuilt the route and its profile: the stats strip under the map settles its height once that is done
  await expect.poll(async () => (await page.locator('#map').boundingBox())?.height, { timeout: 20_000 }).toBe(before?.height);
  const after = await page.locator('#map').boundingBox();
  expect(after?.width).toBe(before?.width);
});

test('wide screens get the side rail, phones get the bottom bar', async ({ page }) => {
  await boot(page, '/?debug&tab=weeks');
  const link = nav(page).getByRole('link', { name: 'Map' });
  await page.setViewportSize({ width: 1194, height: 834 });
  let box = await link.boundingBox();
  expect(box!.x).toBeLessThan(92);
  expect(box!.y).toBeLessThan(400);
  expect((await weeks(page).boundingBox())!.x).toBe(92);
  await page.setViewportSize({ width: 390, height: 844 });
  // the layout follows the resize a frame later
  await expect.poll(async () => (await link.boundingBox())?.y ?? 0).toBeGreaterThan(844 - 70);
  box = await link.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect((await weeks(page).boundingBox())!.x).toBe(0);
  // phones: Today · Weeks · Map (Settings opens from the gear), labels on one line
  await expect(nav(page).getByRole('link')).toHaveText(['Today', 'Weeks', 'Map']);
  await expect(nav(page).getByRole('link', { name: 'Settings' })).toBeHidden();
  for (const l of await nav(page).getByRole('link').all()) expect((await l.boundingBox())!.height).toBeLessThan(70);
  await page.setViewportSize({ width: 360, height: 780 });
  for (const l of await nav(page).locator('.nav-item:visible .nav-label').all()) expect((await l.boundingBox())!.height).toBeLessThan(16);
  // the rail: the same three, and Settings is the bottom item
  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(nav(page).getByRole('link')).toHaveCount(4);
  const settings = (await nav(page).getByRole('link', { name: 'Settings' }).boundingBox())!;
  const map = (await nav(page).getByRole('link', { name: 'Map' }).boundingBox())!;
  expect(settings.y).toBeGreaterThan(map.y + 200);
});
