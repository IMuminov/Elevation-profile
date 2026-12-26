import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTab, mockGeocodeAndRoute, mockMapNetwork, settled } from './helpers';

test.use({ contextOptions: { reducedMotion: 'no-preference' } }); // the moves as they are

// Liquid Glass (Settings → Colour scheme): off by default, applies at once, is kept, and the page stays readable.
async function boot(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1'));
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?debug');
}
const backdrop = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backdropFilter);
const openSheet = async (page: Page) => {
  await goTab(page, 'settings');
  await page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Colour scheme/ }).click();
  return page.getByRole('dialog', { name: 'Colour scheme' });
};

test('the switch and the slider change the glass at once, and a reload keeps them', async ({ page }) => {
  await boot(page);
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-glass', 'on');
  const sheet = await openSheet(page);
  await expect(sheet.getByRole('slider', { name: 'Clearness' })).toBeHidden();
  await sheet.getByRole('switch', { name: /Liquid Glass/ }).click();
  await expect(html).toHaveAttribute('data-glass', 'on');
  await expect.poll(() => backdrop(page, '.nav-shell')).toMatch(/url\("#lg-lens-\d+"\) blur\(7\.25px\)/);
  const slider = sheet.getByRole('slider', { name: 'Clearness' });
  await slider.focus();
  await page.keyboard.press('Home'); // the left end: More Clear
  await expect(slider).toHaveAttribute('aria-valuetext', '100% clear');
  await expect.poll(() => backdrop(page, '.nav-shell')).toContain('blur(4.5px)');
  await page.reload();
  await expect(html).toHaveAttribute('data-glass', 'on');
  await expect(html).toHaveAttribute('style', /--lg-k: ?1/);
  await (await openSheet(page)).getByRole('switch', { name: /Liquid Glass/ }).click();
  await expect(html).not.toHaveAttribute('data-glass', 'on');
  await expect.poll(() => backdrop(page, '.nav-shell')).not.toContain('url');
  await expect(page.locator('svg filter[id^="lg-lens-"]')).toHaveCount(0);
});

for (const scheme of ['instrument', 'paper', 'roadsign', 'carnival', 'ink']) {
  test(`${scheme}: every page is axe clean with the clearest glass, day and night`, async ({ page }) => {
    test.slow();
    await page.addInitScript((s) => { for (const [k, v] of Object.entries({ 'ep:glass': 'on', 'ep:glass-clear': '100', 'ep:scheme': s })) localStorage.setItem(k, v); }, scheme);
    await boot(page);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; window.dispatchEvent(new Event('ep:theme')); }, theme);
      for (const tab of ['today', 'weeks', 'log', 'settings', 'map'] as const) {
        await goTab(page, tab);
        await page.waitForTimeout(500); // the marker's slide and the colour change have ended
        await settled(page);
        const r = await new AxeBuilder({ page }).withRules(['color-contrast']).exclude('#map').exclude('.ns-topbar-title').analyze();
        expect(r.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' '))), `${scheme} ${theme} ${tab}`).toEqual([]);
      }
    }
    const sheet = await openSheet(page);
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(400);
    await settled(page);
    const r = await new AxeBuilder({ page }).include('.ns-sheet').analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
}

test('a device set to more contrast gets the most tinted glass', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await page.addInitScript(() => { localStorage.setItem('ep:glass', 'on'); localStorage.setItem('ep:glass-clear', '100'); });
  await boot(page);
  await expect.poll(() => backdrop(page, '.nav-shell')).toContain('blur(10px)');
});
