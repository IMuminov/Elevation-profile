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

test('opens on Today; each tab shows its page and the address; Back and reload keep the tab', async ({ page }) => {
  await boot(page, '/?debug');
  await expect(page.locator('.ns-page[data-page="today"]')).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  await nav(page).getByRole('link', { name: 'Money' }).click();
  await expect(money(page)).toBeVisible();
  await expect(page).toHaveURL(/tab=money/);

  await nav(page).getByRole('link', { name: 'Map' }).click();
  await expect(money(page)).toBeHidden();
  await expect(page).toHaveURL(/tab=map/);
  await expect(page.locator('#ui-root')).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');

  await nav(page).getByRole('link', { name: 'Trips' }).click();
  await expect(trips(page)).toBeVisible();
  await expect(page).toHaveURL(/tab=trips/);
  await expect(page.locator('#ui-root')).toBeHidden();

  await page.goBack();
  await expect(page).toHaveURL(/tab=map/);
  await expect(trips(page)).toBeHidden();
  await expect(page.locator('#ui-root')).toBeVisible();
  await page.goBack();
  await expect(money(page)).toBeVisible();

  await page.goForward();
  await page.goForward();
  await expect(trips(page)).toBeVisible();
  await page.reload();
  await expect(trips(page)).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Trips' })).toHaveAttribute('aria-current', 'page');
});

test('addresses of the old five tabs open the pages that took their place', async ({ page }) => {
  await boot(page, '/?debug&tab=loads');
  await expect(money(page)).toBeVisible();
  await expect(money(page).getByRole('heading', { name: 'Log in with Telegram' })).toBeVisible(); // the login moved here with the loads
  await page.goto('/?debug&tab=finance');
  await expect(money(page)).toBeVisible();
  await page.goto('/?debug&tab=fuel');
  await expect(trips(page)).toBeVisible();
  await expect(trips(page).getByRole('tab')).toHaveText(['Days', 'Fill-ups', 'Recorded']);
  await page.goto('/?debug&tab=elevation');
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => window.__store?.get().mapMode)).toBe('elevation');
});

test('a shared route link (r=) opens the Map, and the map keeps its size while another page is shown', async ({ page }) => {
  await boot(page, '/?debug&r=-74.17240,40.73570;-87.90650,43.03500');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await expect(money(page)).toBeHidden();
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready'); // the strip settles its height first
  // the strip shows beside the map on wider screens; phones have none
  if (!(await page.evaluate(() => 'compact' in document.documentElement.dataset))) await expect(page.locator('.stats-strip')).toBeVisible();
  const before = await page.locator('#map').boundingBox();
  await nav(page).getByRole('link', { name: 'Money' }).click();
  await expect(money(page)).toBeVisible();
  await page.reload();
  await expect(money(page)).toBeVisible(); // tab=money is kept although the address has a route
  const hidden = await page.locator('#map').boundingBox();
  expect(hidden?.width).toBeGreaterThan(100);
  await nav(page).getByRole('link', { name: 'Map' }).click();
  // the reload rebuilt the route and its profile: the stats strip under the map settles its height once that is done
  await expect.poll(async () => (await page.locator('#map').boundingBox())?.height, { timeout: 20_000 }).toBe(before?.height);
  const after = await page.locator('#map').boundingBox();
  expect(after?.width).toBe(before?.width);
});

test('wide screens get the side rail, phones get the bottom bar', async ({ page }) => {
  await boot(page, '/?debug&tab=money');
  const link = nav(page).getByRole('link', { name: 'Map' });
  await page.setViewportSize({ width: 1194, height: 834 });
  let box = await link.boundingBox();
  expect(box!.x).toBeLessThan(92);
  expect(box!.y).toBeLessThan(400);
  expect((await money(page).boundingBox())!.x).toBe(92);
  await page.setViewportSize({ width: 390, height: 844 });
  // the layout follows the resize a frame later
  await expect.poll(async () => (await link.boundingBox())?.y ?? 0).toBeGreaterThan(844 - 70);
  box = await link.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect((await money(page).boundingBox())!.x).toBe(0);
  // phones: Today · Trips · Money · Map (Settings opens from the gear), labels on one line
  await expect(nav(page).getByRole('link')).toHaveText(['Today', 'Trips', 'Money', 'Map']);
  await expect(nav(page).getByRole('link', { name: 'Settings' })).toBeHidden();
  for (const l of await nav(page).getByRole('link').all()) expect((await l.boundingBox())!.height).toBeLessThan(70);
  await page.setViewportSize({ width: 360, height: 780 });
  for (const l of await nav(page).locator('.nav-item:visible .nav-label').all()) expect((await l.boundingBox())!.height).toBeLessThan(16);
  // the rail: the same four, and Settings is the bottom item
  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(nav(page).getByRole('link')).toHaveCount(5);
  const settings = (await nav(page).getByRole('link', { name: 'Settings' }).boundingBox())!;
  const map = (await nav(page).getByRole('link', { name: 'Map' }).boundingBox())!;
  expect(settings.y).toBeGreaterThan(map.y + 200);
});
