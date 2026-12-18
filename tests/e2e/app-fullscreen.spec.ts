import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

// The full-screen button beside Settings on every page (owner, 2026-12-18).
const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';

async function boot(page: Page, tab: string) {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${BOT}/**`, (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Log in with Telegram again.' }) }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/?tab=${tab}`);
}

// Today and Weeks: the page's top row; the Map: the route planner's head; Settings: its bar
const scopes = {
  today: '.ns-page[data-page="today"]',
  weeks: '.ns-page[data-page="weeks"] .wk-top',
  map: '.route-panel .rp-head',
  settings: '.ns-page[data-page="settings"] .ns-topbar-actions',
} as const;

for (const [tab, scope] of Object.entries(scopes)) {
  test(`${tab}: a Full screen button sits right before Settings, and puts the app full screen`, async ({ page }) => {
    await boot(page, tab);
    const fs = page.locator(scope).getByRole('button', { name: 'Full screen', exact: true });
    await expect(fs).toBeVisible();
    const box = await fs.boundingBox();
    if (tab !== 'settings') {
      // the very next button is Settings, and the two are the same size
      const next = fs.locator('xpath=following-sibling::button[1]');
      await expect(next).toHaveAccessibleName('Settings');
      const gear = await next.boundingBox();
      expect([box?.width, box?.height]).toEqual([gear?.width, gear?.height]);
    }
    if (test.info().project.name.startsWith('mobile')) expect(box && box.width >= 44 && box.height >= 44).toBe(true);
    await fs.click();
    await expect(page.locator(scope).getByRole('button', { name: 'Exit full screen' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await page.locator(scope).getByRole('button', { name: 'Exit full screen' }).click();
    await expect(fs).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  });
}

test('the page bar stays in full screen, so every page can still be reached', async ({ page }) => {
  await boot(page, 'today');
  await page.locator(scopes.today).getByRole('button', { name: 'Full screen', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Pages' });
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Weeks' }).click();
  await expect(page.locator(scopes.weeks).getByRole('button', { name: 'Exit full screen' })).toBeVisible();
});
