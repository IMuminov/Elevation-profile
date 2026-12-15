// The built page carries a Content-Security-Policy (src/security/csp.ts, injected by vite.config.ts). Nothing the app
// itself does may be blocked by it: the map, its worker, the elevation tiles, the pages and the login form.
import { expect, test, type Page } from '@playwright/test';
import { goTab, mockGeocodeAndRoute, mockMapNetwork, showMode } from './helpers';

async function watchViolations(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.exposeFunction('__cspViolation', (v: string) => { seen.push(v); });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) seen.push(m.text()); });
  return seen;
}

test('the page has the policy, and the app runs under it without a single violation', async ({ page }) => {
  const violations = await watchViolations(page);
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?map');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain('https://load-board-bot.imuminov1-618.workers.dev');
  await expect(page.locator('#map canvas')).toBeVisible();
  await showMode(page, 'elevation');
  await page.waitForTimeout(1500);
  for (const tab of ['today', 'weeks', 'settings', 'map'] as const) await goTab(page, tab);
  await page.waitForTimeout(500);
  expect(violations).toEqual([]);
});

test('an injected inline script is blocked', async ({ page }) => {
  const violations = await watchViolations(page);
  await mockMapNetwork(page);
  await page.goto('/?map');
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__injected = true';
    document.body.append(s);
  });
  expect(await page.evaluate(() => (window as unknown as { __injected?: boolean }).__injected === true)).toBe(false);
  await expect.poll(() => violations.length).toBeGreaterThan(0);
});
