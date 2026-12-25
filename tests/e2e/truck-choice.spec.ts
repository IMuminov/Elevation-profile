import { expect, test } from '@playwright/test';

test('Settings offers the two trucks, the Volvo chosen, and remembers the choice', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
  await page.goto('/?tab=settings');
  const volvo = page.getByRole('radio', { name: '2027 Volvo' });
  const freightliner = page.getByRole('radio', { name: '2019–2020 Freightliner' });
  await expect(volvo).toBeChecked();
  await freightliner.check();
  await page.reload();
  await expect(freightliner).toBeChecked();
  await volvo.check();
  await expect(volvo).toBeChecked();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});
