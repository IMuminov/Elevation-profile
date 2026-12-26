import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { goTab, mockGeocodeAndRoute, mockMapNetwork, openSettings } from './helpers';

test.use({ contextOptions: { reducedMotion: 'no-preference' } }); // the moves as they are

// How the app moves (docs/DECISIONS.md, 2026-12-26): pages and trips go with the finger, screens slide over each other,
// and nothing is left behind afterwards. Everything is made up. "Now" is Wed 2026-12-09 10:00 in New York.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const load = (id: string, from: string, to: string) => ({
  id, loadNo: id, rate: 1500, broker: 'Example Broker', weight: null, equipment: null, commodity: null, text: 'Load# x',
  addedAt: '2026-12-01T15:00:00Z', updatedAt: '2026-12-01T15:00:00Z',
  pickup: { when: from, address: '10 MAIN ST DALLAS, TX 75201', zip: '75201' }, delivery: { when: to, address: '500 PEACHTREE ST ATLANTA, GA 30303', zip: '30303' },
  miles: { deadhead: 20, loaded: 780, total: 800 },
});
const LOADS = [load('A1', '12-02-2026 08:00', '12-03-2026 09:00'), load('A2', '12-07-2026 08:00', '12-08-2026 09:00')];

async function boot(page: Page, path = '/?tab=weeks') {
  await page.clock.setFixedTime(new Date('2026-12-09T15:00:00Z'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route(`${API}/**`, (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors })
    : r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: LOADS, fuelups: [], devices: [], days: [] }) }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.addInitScript(() => {
    localStorage.setItem('ep:safety-ack', '1');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:seg:weeks', 'week');
  });
  await page.goto(path);
}
const weeks = (page: Page) => page.locator('.ns-page[data-page="weeks"]');
const left = (l: Locator) => l.evaluate((e) => Math.round(e.getBoundingClientRect().left));

/** A finger that stays down: `to` moves it, `up` lets go. */
async function finger(page: Page, x0: number, y = 420) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  let x = x0;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd') => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await send('touchStart');
  return {
    async to(next: number, seconds = 0.4) {
      const from = x;
      for (let k = 1; k <= 8; k++) { x = from + ((next - from) * k) / 8; await page.waitForTimeout((seconds * 1000) / 8); await send('touchMove'); }
    },
    async up(rest = 0) { if (rest) await page.waitForTimeout(rest * 1000); await send('touchEnd'); await cdp.detach(); },
  };
}

test.describe('the page goes with the finger', () => {
  test.skip(({ isMobile }) => isMobile, 'once');
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a week: its neighbour comes in beside it, and it goes back when let go early', async ({ page }) => {
    await boot(page);
    const body = weeks(page).locator('.wk-body:not([data-ghost])'), pane = weeks(page).locator('.wk-body[data-ghost]');
    await expect(body.locator('.wk-step-label')).toContainText('This week');
    const rest = await left(body);
    const f = await finger(page, 100);
    await f.to(200);
    expect(await left(body)).toBeGreaterThan(rest + 70);
    await expect(pane.locator('.wk-step-label')).toContainText('Last week');
    expect((await left(body)) - (await left(pane))).toBe(390); // side by side, a screen apart
    await f.up(0.5); // rested, less than half way: back
    await expect(pane).toHaveCount(0);
    expect(await left(body)).toBe(rest);
    await expect(body.locator('.wk-step-label')).toContainText('This week');
    // slowly, but past half way: it turns
    const g = await finger(page, 60);
    await g.to(330, 2);
    await g.up(0.5);
    await expect(body.locator('.wk-step-label')).toContainText('Last week');
    await expect(pane).toHaveCount(0);
    expect(await left(body)).toBe(rest);
  });

  test('past the newest week the page only gives a little', async ({ page }) => {
    await boot(page);
    const body = weeks(page).locator('.wk-body:not([data-ghost])');
    await expect(body.locator('.wk-step-label')).toContainText('This week');
    // the newest week in the list may be a later one: go to the end first
    const newer = weeks(page).getByRole('button', { name: 'Newer week' });
    while (await newer.isEnabled()) await newer.click();
    await expect(weeks(page).locator('[data-ghost]')).toHaveCount(0);
    const rest = await left(body);
    const f = await finger(page, 330);
    await f.to(130);
    const pulled = rest - (await left(body));
    expect(pulled).toBeGreaterThan(30);
    expect(pulled).toBeLessThan(110);
    await f.up();
    await expect.poll(() => left(body)).toBe(rest);
  });

  test('a pushed screen: the one under it moves along, and a swipe back can be called off', async ({ page }) => {
    await boot(page, '/?tab=settings');
    await openSettings(page);
    const settings = page.locator('.ns-page[data-page="settings"]');
    const base = settings.locator('.ns-stack-base').first(), layer = settings.locator('.ns-layer');
    await settings.locator('[data-setting="backup"]').click();
    await expect(layer).toBeVisible();
    await expect.poll(() => left(layer)).toBe(0);
    const f = await finger(page, 150, 700);
    await f.to(260);
    expect(await left(layer)).toBeGreaterThan(80);
    expect(await left(base)).toBeLessThan(-60); // still partly aside, coming back with it
    await f.to(170, 0.2);
    await f.up();
    await expect.poll(() => left(layer)).toBe(0);
    const g = await finger(page, 100, 700);
    await g.to(340);
    await g.up();
    await expect(layer).toHaveCount(0);
    expect(await left(base)).toBe(0);
  });
});

test('nothing is left behind: pages, tabs and screens end where they should', async ({ page }) => {
  await boot(page);
  await expect(weeks(page).locator('.wk-hero')).toBeVisible();
  for (const name of ['Trips', 'Month', 'Week', 'Trips']) await weeks(page).getByRole('tab', { name, exact: true }).click(); // faster than the moves
  await expect(weeks(page).locator('[data-ghost]')).toHaveCount(0);
  await expect(weeks(page).locator('.wk-body')).toHaveAttribute('data-view', 'trips');
  for (const t of ['today', 'map', 'log', 'weeks', 'today'] as const) await goTab(page, t);
  await expect(page.locator('.ns-page[data-page="today"]')).toBeVisible();
  await expect(page.locator('[data-leaving]')).toHaveCount(0);
  await expect(page.locator('.ns-page:not([hidden])')).toHaveCount(1);
  await expect(page.locator('.ns-page[aria-hidden]')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-moving'); // the glass has its bent edge again
  await expect(page.locator('[style*="will-change"]')).toHaveCount(0);
});

test('with reduced motion nothing slides', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await boot(page);
  const body = weeks(page).locator('.wk-body');
  await expect(weeks(page).locator('.wk-hero')).toBeVisible();
  const rest = await left(body);
  const xs = await weeks(page).getByRole('tab', { name: 'Month', exact: true }).evaluate(async (tab) => {
    (tab as HTMLElement).click();
    const out: number[] = [];
    for (let i = 0; i < 12; i++) { await new Promise(requestAnimationFrame); out.push(Math.round(document.querySelector('.wk-body')!.getBoundingClientRect().left)); }
    return out;
  });
  expect(new Set(xs)).toEqual(new Set([rest]));
  await expect(body).toHaveCount(1);
});

// Chromium: a page moved, covered by a screen, uncovered and moved again could stay deaf to taps (src/ui/motion.ts)
for (const reducedMotion of ['reduce', 'no-preference'] as const) test(`a page still takes taps after it was covered and moved again (${reducedMotion})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion });
  await boot(page);
  const body = weeks(page).locator('.wk-body:not([data-ghost])');
  const step = (name: string) => body.getByRole('button', { name }).click({ timeout: 5000 });
  const quiet = () => page.waitForFunction(() => !document.querySelector('.ns-layer, [data-ghost]') && document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
  await expect(body.locator('.wk-hero')).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await body.locator('.wk-tile[data-tile="miles"]').click();
    await weeks(page).locator('.ns-layer .ns-back').click();
    await quiet();
    await step('Older week');
    await quiet();
    await goTab(page, 'today');
    await goTab(page, 'weeks');
    await quiet();
    await step('Newer week');
    await quiet();
  }
  await expect(body.locator('.wk-step-label')).toContainText('This week');
});
