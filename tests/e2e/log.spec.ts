import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTab, mockGeocodeAndRoute, mockMapNetwork, settled } from './helpers';

// The Log page: Fill-ups (owner's choice E, 2026-12-23). Every fill-up here is made up.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const ROWS: [string, number, number, string][] = [
  ['10-02', 3.68, 7.4, 'Dallas, TX'], ['10-05', 3.66, 7.2, 'Tulsa, OK'], ['10-09', 3.77, 7.5, 'Joplin, MO'], ['10-12', 3.91, 7.1, 'Gary, IN'], ['10-15', 3.65, 7.3, 'Amarillo, TX'],
  ['10-19', 3.59, 7.4, 'Dallas, TX'], ['10-22', 3.94, 6.9, 'Effingham, IL'], ['10-25', 3.89, 7.3, 'Columbus, OH'], ['10-29', 3.72, 7.3, 'Joplin, MO'], ['11-01', 3.61, 7.0, 'Amarillo, TX'],
  ['11-05', 3.53, 7.2, 'Tulsa, OK'], ['11-08', 3.79, 6.8, 'Joplin, MO'], ['11-12', 3.55, 7.1, 'El Paso, TX'], ['11-16', 3.98, 6.7, 'Carlisle, PA'], ['11-20', 3.84, 6.8, 'Columbus, OH'],
  ['11-24', 3.6, 7.0, 'Tulsa, OK'], ['11-28', 3.46, 6.9, 'Dallas, TX'], ['12-02', 3.48, 6.6, 'Amarillo, TX'], ['12-05', 3.47, 6.8, 'Tulsa, OK'], ['12-08', 3.42, 6.9, 'Amarillo, TX'],
];
const FUELUPS = ROWS.map(([d, price, mpg, label], i) => ({
  id: `L${i}`, gallons: 100, pricePerGal: price, totalUsd: price * 100, odometer: Math.round(mpg * 100), when: `2026-${d}T08:00`, whenIsNow: false,
  location: { lat: null, lng: null, label }, addedAt: `2026-${d}T14:00:00Z`,
}));

async function boot(page: Page, fuelups: unknown[], opts: { login?: boolean; shapes?: boolean | Promise<void> } = {}): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  if (opts.shapes === false) await page.route('**/states/borders.json', (r) => r.fulfill({ status: 404, body: '' }));
  if (opts.shapes instanceof Promise) await page.route('**/states/borders.json', async (r) => { await opts.shapes; await r.continue(); });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.route(`${API}/**`, (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors })
    : r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [], fuelups }) })));
  await page.addInitScript((login) => {
    if (login) localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1');
  }, opts.login !== false);
  await page.goto('/?debug&tab=log');
}
const log = (page: Page) => page.locator('.ns-page[data-page="log"]');
const slider = (page: Page, name: RegExp) => log(page).getByRole('slider', { name });

test('one finger moves both graphs, and the figures are the fill-up under it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, FUELUPS);
  const price = log(page).locator('[data-card="price"]'), mpg = log(page).locator('[data-card="mpg"]');
  await expect(log(page).locator('.lg-at')).toHaveText('Amarillo, TXTue, Dec 8');
  await expect(price.locator('.lg-big')).toHaveText('$3.42');
  await expect(mpg.locator('.lg-big')).toHaveText('6.6'); // 690 dash miles are 660 on the ground
  await expect(price.locator('.lg-chip')).toContainText('Down');
  await expect(price.locator('.lg-chip')).toHaveAttribute('data-good', 'true');
  await expect(mpg.locator('.lg-chip')).toHaveAttribute('data-good', 'false');

  const box = (await slider(page, /^Price/).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 4, box.y + 60, { steps: 6 });
  await expect(log(page).locator('.lg-at')).toHaveText('Dallas, TXFri, Oct 2');
  await expect(price.locator('.lg-big')).toHaveText('$3.68');
  await expect(mpg.locator('.lg-big')).toHaveText('—'); // the first one: nothing to measure from
  await page.mouse.up();
  const x = (l: ReturnType<typeof slider>) => l.locator('.cc-cursor').evaluate((e) => (e as HTMLElement).style.left);
  expect(await x(slider(page, /^Price/))).toBe(await x(slider(page, /^MPG/)));
  await slider(page, /^MPG/).press('ArrowRight');
  await expect(price.locator('.lg-big')).toHaveText('$3.66');
  await expect(slider(page, /^Price/)).toHaveAttribute('aria-valuetext', 'Mon, Oct 5, Tulsa, OK: $3.66 a gallon');
});

test('the map arriving during a drag does not take the graph from under the finger', async ({ page }) => {
  let arrive = (): void => undefined;
  await boot(page, FUELUPS, { shapes: new Promise<void>((done) => { arrive = done; }) });
  const plot = slider(page, /^Price/);
  await expect(plot).toBeVisible();
  await expect(log(page).locator('.lg-map-wait')).toBeAttached();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + 40);
  await page.mouse.down();
  arrive();
  await expect(log(page).locator('.lg-map svg')).toBeAttached();
  await page.mouse.move(box.x + 4, box.y + 40, { steps: 4 });
  await expect(log(page).locator('[data-card="price"] .lg-big')).toHaveText('$3.68');
  await page.mouse.up();
});

test('the states: the headline, the map, the prices, and every state behind "All states"', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, FUELUPS);
  const card = log(page).locator('[data-card="states"]');
  await expect(card.getByRole('heading')).toHaveText('75% of your diesel comes from Texas, Oklahoma and Missouri');
  await expect(card.getByRole('img')).toHaveAttribute('aria-label', /^Map: Texas 40%, Oklahoma 20%, Missouri 15%/);
  await expect(card.locator('.lg-map-state[data-code="TX"]')).toHaveAttribute('data-shade', '3');
  await expect(card.locator('.lg-map-state[data-shade]')).toHaveCount(7);
  await expect(card.getByRole('listitem')).toHaveCount(4);
  await expect(card.getByRole('listitem').first()).toContainText('Texas');
  await expect(card.getByRole('listitem').first()).toContainText('8 fill-ups · 40% of your diesel');
  await expect(card.getByRole('listitem').first()).toContainText(/\d+¢ under/);
  await card.getByRole('button', { name: 'All 7 states' }).click();
  await expect(log(page).getByRole('group', { name: 'States', exact: true }).getByRole('listitem')).toHaveCount(7);
  await log(page).locator('.ns-layer .ns-back').click();
  await expect(log(page).locator('.ns-layer')).toHaveCount(0);
  await log(page).getByRole('button', { name: /^All fill-ups/ }).click();
  await expect(log(page).locator('.fp-fillups .ns-row-btn')).toHaveCount(1); // this week's
  await expect(log(page).locator('.fp-fillups')).toContainText('Amarillo, TX');
});

test('Fill up opens the form; without the outlines the list stands without a map; logged out says where to log in', async ({ page, browser }) => {
  await boot(page, FUELUPS, { shapes: false });
  await expect(log(page)).toContainText('The map could not load.');
  await expect(log(page).locator('.lg-states li').first()).toContainText('Texas');
  await log(page).getByRole('button', { name: 'Fill up', exact: true }).click();
  await expect(page.locator('.ns-sheet')).toBeVisible();
  const other = await (await browser.newContext()).newPage();
  await boot(other, [], { login: false });
  await log(other).getByRole('button', { name: 'Open Weeks' }).click();
  await expect(other.locator('.ns-page[data-page="weeks"]')).toBeVisible();
});

test('one fill-up, and none, still make a page', async ({ page }) => {
  await boot(page, FUELUPS.slice(-1));
  await expect(log(page).locator('[data-card="price"] .lg-big')).toHaveText('$3.42');
  await expect(log(page).locator('[data-card="mpg"]')).toContainText('are needed to work out your MPG');
  await expect(log(page).locator('.lg-chip')).toHaveCount(0);
  await expect(log(page).getByRole('heading', { level: 2 }).last()).toHaveText('All of your diesel comes from Texas');
});
test('no fill-ups yet', async ({ page }) => {
  await boot(page, []);
  await expect(log(page)).toContainText('No fill-ups yet. Tap Fill up to add the first one.');
});

for (const theme of ['light', 'dark'] as const) {
  test(`fits a phone and an iPad, axe clean (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 402, height: 874 });
    await boot(page, FUELUPS);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(log(page).locator('.lg-map svg')).toBeVisible();
    for (const [name, w, hgt] of [['s26', 360, 780], ['iphone', 402, 874], ['ipad', 1032, 1376], ['ipad-wide', 1376, 1032]] as const) {
      await page.setViewportSize({ width: w, height: hgt });
      expect(await log(page).locator('.ns-scroll').evaluate((e) => e.scrollWidth <= e.clientWidth), name).toBe(true);
      for (const b of await log(page).getByRole('button').all()) expect((await b.boundingBox())!.height, name).toBeGreaterThanOrEqual(43.5);
      const side = (await log(page).locator('.lg-side').boundingBox())!, trends = (await log(page).locator('.lg-trends').boundingBox())!;
      expect(side.x > trends.x + 100, name).toBe(w > 800);
      await page.setViewportSize({ width: w, height: Math.max(hgt, w > 800 ? 0 : 1560) }); // the whole page in one picture
      await page.screenshot({ path: `tests/e2e/shots/log-${name}-${theme}.png` });
    }
    await settled(page);
    const r = await new AxeBuilder({ page }).include('.ns-page[data-page="log"]').analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await goTab(page, 'today');
    await expect(log(page)).toBeHidden();
  });
}
