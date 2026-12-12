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
const loads = (page: Page) => page.locator('.loads-page');
const fuel = (page: Page) => page.locator('.fuel-page');

test('opens on Today; each tab shows its page and the address; Back and reload keep the tab', async ({ page }) => {
  await boot(page, '/?debug');
  await expect(page.locator('.ns-page[data-page="today"]')).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  await nav(page).getByRole('link', { name: 'Loads' }).click();
  await expect(loads(page)).toBeVisible();
  await expect(page).toHaveURL(/tab=loads/);

  await nav(page).getByRole('link', { name: 'Map' }).click();
  await expect(loads(page)).toBeHidden();
  await expect(page).toHaveURL(/tab=map/);
  await expect(page.locator('#ui-root')).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');

  await nav(page).getByRole('link', { name: 'Fuel' }).click();
  await expect(fuel(page)).toBeVisible();
  await expect(page).toHaveURL(/tab=fuel/);
  await expect(page.locator('#ui-root')).toBeHidden();

  await page.goBack();
  await expect(page).toHaveURL(/tab=map/);
  await expect(fuel(page)).toBeHidden();
  await expect(page.locator('#ui-root')).toBeVisible();
  await page.goBack();
  await expect(loads(page)).toBeVisible();

  await page.goForward();
  await page.goForward();
  await expect(fuel(page)).toBeVisible();
  await page.reload();
  await expect(fuel(page)).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Fuel' })).toHaveAttribute('aria-current', 'page');
});

test('a shared route link (r=) opens the Map, and the map keeps its size while another page is shown', async ({ page }) => {
  await boot(page, '/?debug&r=-74.17240,40.73570;-87.90650,43.03500');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await expect(loads(page)).toBeHidden();
  await expect(nav(page).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
  await page.waitForFunction(() => window.__store?.get().profileStatus === 'ready'); // the strip settles its height first
  // the strip shows beside the map on wider screens; phones have none
  if (!(await page.evaluate(() => 'compact' in document.documentElement.dataset))) await expect(page.locator('.stats-strip')).toBeVisible();
  const before = await page.locator('#map').boundingBox();
  await nav(page).getByRole('link', { name: 'Loads' }).click();
  await expect(loads(page)).toBeVisible();
  await page.reload();
  await expect(loads(page)).toBeVisible(); // tab=loads is kept although the address has a route
  const hidden = await page.locator('#map').boundingBox();
  expect(hidden?.width).toBeGreaterThan(100);
  await nav(page).getByRole('link', { name: 'Map' }).click();
  const after = await page.locator('#map').boundingBox();
  expect(after?.width).toBe(before?.width);
  expect(after?.height).toBe(before?.height);
});

test('wide screens get the side rail, phones get the bottom bar', async ({ page }) => {
  await boot(page, '/?debug&tab=loads');
  const link = nav(page).getByRole('link', { name: 'Map' });
  await page.setViewportSize({ width: 1194, height: 834 });
  let box = await link.boundingBox();
  expect(box!.x).toBeLessThan(92);
  expect(box!.y).toBeLessThan(400);
  await expect(page.locator('.fin-page')).toHaveCSS('left', '92px');
  await page.setViewportSize({ width: 390, height: 844 });
  box = await link.boundingBox();
  expect(box!.y).toBeGreaterThan(844 - 70);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator('.fin-page')).toHaveCSS('left', '0px');
  // phones: Today · Loads · Map · Elevation · Fuel · Finance (Settings opens from the gear), labels on one line
  await expect(nav(page).getByRole('link')).toHaveCount(6);
  await expect(nav(page).getByRole('link', { name: 'Settings' })).toBeHidden();
  for (const l of await nav(page).getByRole('link').all()) expect((await l.boundingBox())!.height).toBeLessThan(70);
  await page.setViewportSize({ width: 360, height: 780 });
  for (const l of await nav(page).locator('.nav-item:visible .nav-label').all()) expect((await l.boundingBox())!.height).toBeLessThan(16);
  // the rail: no Elevation page, Settings is the bottom item
  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(nav(page).getByRole('link')).toHaveCount(6);
  await expect(nav(page).getByRole('link', { name: 'Elevation' })).toBeHidden();
  const settings = (await nav(page).getByRole('link', { name: 'Settings' }).boundingBox())!;
  const finance = (await nav(page).getByRole('link', { name: 'Finance' }).boundingBox())!;
  expect(settings.y).toBeGreaterThan(finance.y + 200);
});
