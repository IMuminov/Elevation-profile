import { expect, test } from '@playwright/test';
import { mockMapNetwork, openAdvanced, openSettings } from './helpers';

test('driving history controls persist and stay scoped to the account', async ({ page }, info) => {
  await mockMapNetwork(page);
  await page.route('**/api/**', (r) =>
    r.fulfill({
      json: { loads: [], days: [] },
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' },
    }),
  );
  await page.addInitScript(() => {
    const id = sessionStorage.getItem('owner') ?? '101';
    localStorage.setItem(
      'ep:loads-auth',
      JSON.stringify({ kind: 'tg', value: btoa(JSON.stringify({ id })) }),
    );
  });
  await page.goto('/?debug');
  await openSettings(page);
  await openAdvanced(page);
  const panel = page.locator('.history-settings');
  await expect(panel).toContainText('Prospective validation');
  const toggle = panel.getByRole('button', { name: /^Driving history/ });
  await expect(toggle).toContainText('Learning');
  await toggle.click();
  await expect(toggle).toContainText('Off');
  await page.reload();
  await openSettings(page);
  await openAdvanced(page);
  await expect(toggle).toContainText('Off');
  await toggle.click();
  page.once('dialog', (d) => d.accept('Truck 42'));
  await panel.getByRole('button', { name: /^Truck/ }).click();
  await expect(panel).toContainText('Truck 42');
  await expect(panel).toContainText('No eligible intervals yet');
  for (const [width, height] of [[390,844],[844,390],[1024,1366],[1366,1024]] as const) {
    await page.setViewportSize({width,height});
    await expect(panel).toBeVisible();
    await expect.poll(() => panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await panel.screenshot({ path: info.outputPath('history-settings.png') });
  await page.evaluate(() => sessionStorage.setItem('owner', '202'));
  await page.reload();
  await openSettings(page);
  await openAdvanced(page);
  await expect(panel).toContainText('Truck 1');
  await expect(panel).not.toContainText('Truck 42');
});
