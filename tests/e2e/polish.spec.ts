import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { gotoAddress, mockGeocodeAndRoute, mockMapNetwork } from './helpers';

// Fuel+Finance Part 7: the native-feel checklist (PLAN §2.5) at every viewport, in light and dark: no horizontal
// scroll, nothing cut off inside a row or card, every button at least 44 px tall, the bottom bar's labels on one line,
// and no axe violations. With AFTER_SHOTS=1 it also writes the "after" pictures to docs/review/fuel-finance/after/.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'MADE-UP FREIGHT', weight: null, equipment: null, commodity: null, text: 'Load# x', addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z' };
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
const STORY = { ...base, id: 'MADE-LOAD-1', loadNo: 'MADE-LOAD-1', rate: 2400, pickup: stopOf('12-08-2026 08:00', '100 TEST RD JERSEY CITY, NJ 07097', '07097'), delivery: stopOf('12-10-2026 18:00', '500 E SAMPLE AVE OAK CREEK, WI 53154', '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
const NEXT = { ...base, id: 'T2', loadNo: 'T2', rate: 1000, pickup: stopOf('12-11-2026', '10 MAIN ST DALLAS, TX 75201', '75201'), delivery: stopOf('12-12-2026', '500 PEACHTREE ST ATLANTA, GA 30303', '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };
const LAST = { ...base, id: 'T3', loadNo: 'T3', rate: 1500, pickup: stopOf('12-02-2026 08:00', '10 MAIN ST DALLAS, TX 75201', '75201'), delivery: stopOf('12-03-2026 09:00', '500 PEACHTREE ST ATLANTA, GA 30303', '30303'), miles: { deadhead: 0, loaded: 780, total: 780 } };

const VIEWPORTS = [
  { name: '360x780', width: 360, height: 780 },
  { name: '390x844', width: 390, height: 844 },
  { name: '412x915', width: 412, height: 915 },
  { name: '844x390', width: 844, height: 390 }, // a rotated phone
  { name: '834x1194', width: 834, height: 1194 },
  { name: '1194x834', width: 1194, height: 834 },
  { name: '1440x900', width: 1440, height: 900 }, // a desktop (design Part 6)
] as const;

async function boot(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [LAST, NEXT, STORY] }) });
  });
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:safety-ack', '1');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
  });
  await gotoAddress(page, '/?tab=money');
}

const go = (page: Page, tab: string) => page.evaluate((t) => window.dispatchEvent(new CustomEvent('ep:go', { detail: t })), tab);
const setTheme = (page: Page, theme: 'light' | 'dark') => page.evaluate((t) => { document.documentElement.dataset.theme = t; window.dispatchEvent(new Event('ep:theme')); }, theme);

interface Screen { id: string; scope: string; open(page: Page): Promise<void> }
const SCREENS: Screen[] = [
  ...(['Days', 'Fill-ups', 'Recorded'] as const).map((seg): Screen => ({
    id: `trips-${seg.toLowerCase().replace('-', '')}`, scope: '.fuel-page',
    open: async (p) => { await go(p, 'trips'); await p.locator('.fuel-page').waitFor({ state: 'visible' }); await p.locator('.fuel-page .ns-seg').getByRole('tab', { name: seg, exact: true }).click(); },
  })),
  { id: 'today', scope: '.ns-page[data-page="today"]', open: async (p) => { await go(p, 'today'); await expect(p.locator('.ns-page[data-page="today"] .ns-tile').first()).toBeVisible(); } },
  ...(['Week', 'Month', 'Costs'] as const).map((seg): Screen => ({
    id: `money-${seg.toLowerCase()}`, scope: '.ns-page[data-page="money"]',
    open: async (p) => { await go(p, 'money'); await p.locator('.ns-page[data-page="money"]').waitFor({ state: 'visible' }); await p.locator('.ns-page[data-page="money"]').getByRole('tab', { name: seg }).click(); },
  })),
  ...(['Week', 'Trips', 'Month'] as const).map((seg): Screen => ({
    id: `weeks-${seg.toLowerCase()}`, scope: '.ns-page[data-page="weeks"]',
    open: async (p) => { await go(p, 'weeks'); await p.locator('.ns-page[data-page="weeks"]').waitFor({ state: 'visible' }); await p.locator('.ns-page[data-page="weeks"]').getByRole('tab', { name: seg, exact: true }).click(); },
  })),
  { id: 'settings', scope: '.ns-page[data-page="settings"]', open: async (p) => { await go(p, 'settings'); await p.locator('.ns-page[data-page="settings"]').waitFor({ state: 'visible' }); } },
];

async function check(page: Page, s: Screen, label: string): Promise<void> {
  const scope = page.locator(s.scope).first();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label}: horizontal scroll`).toBe(true);
  // nothing inside a row, card or tile is wider than its box (text cut off or overflowing)
  const cut = await scope.evaluate((el) => [...el.querySelectorAll<HTMLElement>('.ns-row, .ns-hero, .ns-tile, .ns-seg, .load-bar, .stat-box')]
    .filter((n) => n.offsetParent !== null && n.scrollWidth > n.clientWidth + 1).map((n) => n.className));
  expect(cut, `${label}: wider than its box`).toEqual([]);
  for (const b of await scope.locator('button:visible, [role="tab"]:visible, [role="switch"]:visible').all()) {
    const box = await b.boundingBox();
    if (box) expect(box.height, `${label}: ${(await b.innerText()).slice(0, 30) || (await b.getAttribute('aria-label'))}`).toBeGreaterThanOrEqual(43.5);
  }
  const r = await new AxeBuilder({ page }).include(s.scope).analyze();
  expect(r.violations.map((v) => `${label} ${v.id}: ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test(`${vp.name}: every page, light and dark`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await boot(page);
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await setTheme(page, theme);
      for (const s of SCREENS) {
        await s.open(page);
        await page.waitForTimeout(150);
        const label = `${vp.name} ${theme} ${s.id}`;
        await check(page, s, label);
        // the bottom bar: labels on one line (a phone), never wrapped
        for (const l of await page.locator('nav .nav-item:visible .nav-label:visible').all()) expect((await l.boundingBox())!.height, `${label}: nav label`).toBeLessThan(16);
        if (process.env.AFTER_SHOTS === '1' && theme === 'light' && ['390x844', '1194x834', '1440x900'].includes(vp.name)) {
          await page.screenshot({ path: `docs/review/fuel-finance/after/${vp.name}-${s.id}.png` });
        }
      }
    }
  });
}

// Design Part 6: Money · Week on a desktop: the weeks list is a narrow column (no calc height), and the week beside it
// uses three columns: the hero beside the money flow, the loads two columns wide.
test('1440x900: Money · Week uses the width', async ({ page, isMobile }) => {
  test.skip(isMobile, 'wide checks run once, in the desktop project');
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  const money = page.locator('.ns-page[data-page="money"]');
  await money.getByRole('tab', { name: 'Week' }).click();
  const split = money.locator('.ns-split');
  await expect(split.locator('.ns-week .ns-hero')).toBeVisible();
  const cols = await split.locator('.ns-week').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter((t) => t.endsWith('px')).length);
  expect(cols).toBe(3);
  const master = (await split.locator('.ns-split-master').boundingBox())!;
  const detail = (await split.locator('.ns-split-detail').boundingBox())!;
  expect(master.width).toBeLessThanOrEqual(301);
  expect(detail.width).toBeGreaterThan(900);
  const hero = (await split.locator('.ns-week > .ns-hero').boundingBox())!;
  const flow = split.locator('.ns-week > .viz-wf');
  if (await flow.count()) expect(Math.abs((await flow.boundingBox())!.y - hero.y)).toBeLessThan(4); // side by side
  await page.screenshot({ path: 'tests/e2e/shots/money-1440-week.png' });
});
