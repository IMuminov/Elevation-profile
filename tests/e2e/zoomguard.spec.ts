import { expect, test } from '@playwright/test';
import { mockMapNetwork } from './helpers';

// Safari can leave the page enlarged (src/ui/zoomGuard.ts, src/styles/base.css). There is no Safari here and this
// Chromium cannot be zoomed by a page test, so the zoom is a made-up number and the test checks what the page does.
test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'touch screens only'));

test('no field is small enough for Safari to enlarge the page', async ({ page }) => {
  await mockMapNetwork(page);
  for (const tab of ['map', 'settings']) {
    await page.goto(`/?tab=${tab}`);
    await expect(page.locator('.nav-shell')).toBeVisible();
    const small = await page.evaluate(() => [...document.querySelectorAll('input, select, textarea')]
      .filter((e) => !['range', 'checkbox', 'radio', 'file'].includes(e.getAttribute('type') ?? '') && parseFloat(getComputedStyle(e).fontSize) < 16)
      .map((e) => e.id || e.className));
    expect(small).toEqual([]);
  }
});

test('back from another app with the page enlarged by itself: its size is put back, and two fingers may enlarge it again', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { zoom: number; metas: string[] };
    w.zoom = 1; w.metas = [];
    Object.defineProperty(window.visualViewport!, 'scale', { get: () => w.zoom });
  });
  await mockMapNetwork(page);
  await page.goto('/?tab=settings');
  await expect(page.locator('.ns-page[data-page="settings"]')).toBeVisible();
  const usual = await page.locator('meta[name="viewport"]').getAttribute('content');
  await page.evaluate(() => {
    const w = window as unknown as { zoom: number; metas: string[] };
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!;
    new MutationObserver(() => { w.metas.push(meta.content); if (meta.content.includes('maximum-scale=1')) w.zoom = 1; }).observe(meta, { attributes: true });
    w.zoom = 1.8;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as { metas: string[] }).metas)).toEqual([`${usual}, maximum-scale=1`, usual]);
});
