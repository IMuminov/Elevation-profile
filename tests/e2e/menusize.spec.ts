import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

test.use({ contextOptions: { reducedMotion: 'no-preference' } }); // the moves as they are

test.use({ storageState: { cookies: [], origins: [] } }); // the shrinking is on, as for a user

const menuIs = (page: Page, state: 'small' | 'full', timeout = 6000) => expect(page.locator('html')).toHaveAttribute('data-menu', state, { timeout });
async function boot(page: Page, tab: string): Promise<void> {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, body: '404' }));
  await page.goto(`/?debug&tab=${tab}`);
}
/** The menu's box once its size has settled. */
async function box(page: Page) {
  await page.waitForTimeout(500);
  return (await page.locator('.nav-shell').boundingBox())!;
}

test('the menu shrinks to half its size in place, stays small while scrolling and grows after', async ({ page }) => {
  await boot(page, 'map');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const map = async () => (await page.locator('#map').boundingBox())!.height;
  const full = await box(page);
  await menuIs(page, 'small');
  const small = await box(page);
  expect(small.width).toBeCloseTo(full.width / 2, 0);
  expect(small.height).toBeCloseTo(full.height / 2, 0);
  expect(small.x + small.width / 2).toBeCloseTo(full.x + full.width / 2, 0);
  expect(small.y + small.height).toBeCloseTo(full.y + full.height, 0);
  const before = await map();
  await page.mouse.move(100, 300);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 20);
    await page.waitForTimeout(100);
    await menuIs(page, 'small');
  }
  await menuIs(page, 'full', 2000);
  expect(await map()).toBe(before); // the menu floats: the page does not move
  await menuIs(page, 'small', 4000);
});

test('the mouse coming near makes it grow, and it stays while the mouse is there', async ({ page }) => {
  await boot(page, 'settings');
  await menuIs(page, 'small');
  const b = await box(page);
  await page.mouse.move(b.x + b.width / 2, b.y - 20);
  await menuIs(page, 'full', 1000);
  await page.waitForTimeout(3500);
  await menuIs(page, 'full', 100);
  await page.mouse.move(5, 5);
  await menuIs(page, 'small');
});

test('one tap on the small menu opens the page under the finger; a tap beside it only makes it grow', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'needs a touch screen');
  await boot(page, 'settings');
  for (const tab of ['map', 'log', 'weeks', 'today']) {
    await menuIs(page, 'small');
    await page.waitForTimeout(450);
    const r = (await page.locator(`.nav-item[data-tab="${tab}"]`).boundingBox())!;
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await expect(page.locator('#app')).toHaveAttribute('data-tab', tab);
    await menuIs(page, 'full', 500);
  }
  await menuIs(page, 'small');
  const b = await box(page);
  await page.touchscreen.tap(b.x - 8, b.y + b.height / 2);
  await menuIs(page, 'full', 500);
  await page.waitForTimeout(450);
  await expect(page.locator('#app')).toHaveAttribute('data-tab', 'today');
  await page.locator('.nav-item[data-tab="log"]').tap(); // full size: an ordinary tap
  await expect(page.locator('#app')).toHaveAttribute('data-tab', 'log');
});

test('the keyboard makes it grow', async ({ page }) => {
  await boot(page, 'settings');
  await menuIs(page, 'small');
  await page.keyboard.press('Shift+Tab'); // the menu is the last thing on the page
  await expect(page.locator('.nav-item:focus')).toHaveCount(1);
  await menuIs(page, 'full', 500);
});

test('a press shows the marker under the finger, sliding moves it, letting go opens that page; no tap flash', async ({ page }) => {
  await boot(page, 'today');
  const nav = page.locator('.nav-shell'), app = page.locator('#app');
  const item = (t: string) => page.locator(`.nav-item[data-tab="${t}"]`);
  const at = async (t: string) => { const r = (await item(t).boundingBox())!; return [r.x + r.width / 2, r.y + r.height / 2] as const; };
  expect(await item('map').evaluate((e) => getComputedStyle(e).getPropertyValue('-webkit-tap-highlight-color'))).toBe('rgba(0, 0, 0, 0)');
  await page.mouse.move(...await at('today'));
  await menuIs(page, 'full', 1000);
  await page.waitForTimeout(450);
  await page.mouse.down();
  await expect(nav).toHaveAttribute('data-press', 'tap');
  await page.mouse.move(...await at('log'), { steps: 5 });
  await expect(nav).toHaveAttribute('data-press', 'slide');
  await expect(item('log')).toHaveAttribute('data-aim', '');
  await expect(app).toHaveAttribute('data-tab', 'today'); // not until it lifts
  await page.mouse.up();
  await expect(app).toHaveAttribute('data-tab', 'log');
  await expect(nav).not.toHaveAttribute('data-press');
  // slid off the menu: nothing happens
  await page.mouse.move(...await at('map'));
  await page.mouse.down();
  await page.mouse.move(200, 200, { steps: 5 });
  await page.mouse.up();
  await expect(app).toHaveAttribute('data-tab', 'log');
  // each press is one step back in the history
  await page.goBack();
  await expect(app).toHaveAttribute('data-tab', 'today');
});
