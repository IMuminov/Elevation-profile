import { expect, test } from '@playwright/test';
import { mockMapNetwork } from './helpers';

test('touch: tap does nothing, hold opens popup, next tap closes it', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-chromium', 'touch only');
  await mockMapNetwork(page);
  await page.goto('/?debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const box = (await page.locator('#map').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchEnd', touchPoints: Array<{ x: number; y: number }>) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const popup = page.locator('.inspect-popup');

  await touch('touchStart', [{ x, y }]);
  await touch('touchEnd', []);
  await page.waitForTimeout(1000);
  await expect(popup).toHaveCount(0);

  await touch('touchStart', [{ x, y }]);
  await page.waitForTimeout(900);
  await touch('touchEnd', []);
  await page.waitForTimeout(800);
  await expect(popup).toBeVisible();

  await touch('touchStart', [{ x: x - 100, y: y + 100 }]);
  await touch('touchEnd', []);
  await expect(popup).toHaveCount(0);
});
