import { expect, test } from '@playwright/test';
import { mockMapNetwork, pressMap } from './helpers';

test('touch: tap does nothing, hold opens popup, next tap closes it', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-chromium', 'touch only');
  await mockMapNetwork(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const box = (await page.locator('#map').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const popup = page.locator('.inspect-popup');

  await pressMap(page, 80, { x, y, touch: true }); // a tap
  await page.waitForTimeout(1000);
  await expect(popup).toHaveCount(0);

  await pressMap(page, 900, { x, y, touch: true }); // a hold
  await expect(popup).toBeVisible();
  await page.waitForTimeout(800); // a tap right after the release is ignored on purpose (LONG_PRESS_CLICK_GUARD_MS)

  await pressMap(page, 80, { x: x - 100, y: y + 100, touch: true }); // a tap elsewhere closes it
  await expect(popup).toHaveCount(0);
});
