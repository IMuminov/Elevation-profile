import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, openAdvanced, openFuelNow, openSettings, openTruckSheet, showMode, waitForProfile } from './helpers';

const A: [number, number] = [-74.1724, 40.7357];
const B: [number, number] = [-87.9065, 43.035];

/** `flat` = a drivable level route (default); `ramp` = the steep test ramp used by the elevation specs. */
async function setup(page: Page, withRoute = true, tile: 'flat' | 'ramp' = 'flat') {
  await mockMapNetwork(page);
  if (tile === 'ramp') {
    await page.route('**/elevation-tiles-prod/terrarium/**', (r) =>
      r.fulfill({
        path: 'tests/fixtures/tiles/terrarium-ramp.png',
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
  }
  await mockGeocodeAndRoute(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  if (!withRoute) return;
  await page.evaluate(
    ([a, b]) => {
      const s = window.__store!;
      s.set({ terrain: { ...s.get().terrain, enabled3d: false } });
      const start = { id: 'a', lngLat: a as [number, number], label: 'Newark, New Jersey' };
      const end = { id: 'b', lngLat: b as [number, number], label: 'Milwaukee, Wisconsin' };
      s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
    },
    [A, B],
  );
  await waitForProfile(page);
}

/** The current route's fuel cards: Today → Fuel now (they were the Fuel page's Now view). */
const NOW = '.ns-page[data-page="today"]';
const openTruck = async (page: Page) => { await openFuelNow(page); };
/** The Drive rows push their screen over Fuel now (speed vs fuel, compare routes, diagnostics). */
const push = async (page: Page, name: string) => {
  await page.locator(NOW).getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(page.locator(`${NOW} .ns-layer`)).toHaveCount(2);
  await expect(page.locator(`${NOW} .ns-layer`).last().locator('.ns-back')).toHaveText('Fuel now');
};
const back = async (page: Page) => {
  await page.locator(`${NOW} .ns-layer`).last().locator('.ns-back').click();
  await expect(page.locator(`${NOW} .ns-layer`)).toHaveCount(1);
};

test('truck page: six metrics from the real engine, no NaN, route preserved', async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const routeBefore = await page.evaluate(() => JSON.stringify(window.__store!.get().routes[0]?.distance));
  await openTruck(page);

  await expect(page.locator('.tk-metric')).toHaveCount(6);
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText(/^\d+\.\d$/, { timeout: 30_000 });
  await expect(page.locator('[data-metric="totalFuel"]')).toHaveText(/^\d/);
  await expect(page.locator('[data-metric="terrainImpact"]')).toHaveText(/gal$/);
  const text = (await page.locator(NOW).innerText()) ?? '';
  expect(text).not.toMatch(/NaN|Infinity|undefined/);

  // switching keeps the route and does not reload the page
  const stillThere = await page.evaluate(() => JSON.stringify(window.__store!.get().routes[0]?.distance));
  expect(stillThere).toBe(routeBefore);
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' }).click();
  await expect(page.locator(NOW)).toBeHidden();
  expect(await page.evaluate(() => window.__store!.get().profileStatus)).toBe('ready');
  // existing elevation chart and stats strip still render (on a phone the chart shows in Elevation mode)
  await showMode(page, 'elevation');
  await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  // the strip shows beside the chart, but not on a phone's graph-only view
  if (!(await page.evaluate(() => 'compact' in document.documentElement.dataset))) await expect(page.locator('.stats-strip')).toBeVisible();
  expect(errors).toEqual([]);
});

test('truck page: the slider updates the sentence, in dollars at the fill-up price', async ({ page }) => {
  test.slow();
  // the diesel price comes from the fill-ups kept on this device (no price is typed)
  await page.addInitScript(() => {
    const when = new Date(Date.now() - 86_400_000).toISOString();
    const fill = { id: 'F1', gallons: 120, pricePerGal: 3.8, totalUsd: 456, when, whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: when };
    localStorage.setItem('ep:fillups:v1', JSON.stringify({ v: 1, syncedAt: when, items: [fill] }));
  });
  await setup(page);
  await openTruck(page);
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText(/^\d+\.\d$/, { timeout: 30_000 });
  await push(page, 'Speed vs fuel');
  const sentence = page.locator('[data-sentence]');
  await expect(sentence).toContainText('mph');
  const normal = Number(await page.locator('#tk-speed').inputValue()); // the normal cruising speed (setting)
  await page.locator('#tk-speed').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.tk-speed-value')).toHaveText(`${normal - 5} mph`);
  await expect(sentence).toContainText(`At ${normal - 5} mph`, { timeout: 30_000 });
  await expect(sentence).toContainText(`than at ${normal} mph`);
  await expect(sentence).toContainText('$');
  await expect(page.locator('[data-metric="tripCost"]')).toHaveText(/^\$/);
  // the detailed comparison (its own screen) is collapsed by default and has a table when opened
  await back(page);
  await push(page, 'Compare routes');
  await expect(page.locator('.tk-compare table')).toBeHidden();
  await page.getByText('Compare all speeds').click();
  await expect(page.locator('.tk-table tbody tr').first()).toBeVisible();
  expect(await page.locator('.tk-table tbody tr').count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator('.tk-table tbody tr td:nth-child(4)').first()).toHaveText(/^\$/); // cost at the fill-up price
  await expect(page.locator('.tk-table tr.selected')).toHaveCount(1);
});

test('settings: three ordinary truck settings validate and persist after reload; no diesel price field', async ({ page }) => {
  await setup(page, false);
  await openTruck(page);
  await expect(page.locator('.tk-empty')).toContainText("Open a load's route on the Map");
  await openSettings(page);
  const set = async (title: string, value: string): Promise<void> => {
    const sheet = await openTruckSheet(page, title);
    await sheet.locator('input').fill(value);
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(sheet).toBeHidden();
  };
  // cruising speed is on Settings itself; weight and typical MPG (replaced by the fill-ups) are under Advanced
  await set('Cruising speed', '68');
  const rows = page.locator('.ns-page[data-page="settings"]');
  await expect(rows.getByRole('button', { name: /^Cruising speed/ })).toContainText('68 mph');
  await expect(rows.getByRole('button', { name: /^Gross vehicle weight/ })).toHaveCount(0);
  await openAdvanced(page);
  await set('Gross vehicle weight', '62000');
  await set('Typical fuel economy', '7.5');
  await expect(page.locator('#tk-f-price')).toHaveCount(0); // the price comes from the fill-ups
  await expect(rows.getByRole('button', { name: /^Gross vehicle weight/ })).toContainText('62,000 lb');
  await expect(rows.getByRole('button', { name: /^Typical fuel economy/ })).toContainText('7.5 mpg');
  // invalid input is rejected with a message, the sheet stays open and nothing is saved
  const sheet = await openTruckSheet(page, 'Gross vehicle weight');
  await sheet.locator('input').fill('5');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet.locator('#tk-f-weight-msg')).toContainText('between');
  await expect(sheet).toBeVisible();
  await sheet.locator('input').fill('62000');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();

  await page.reload();
  // the reload opens the page it was on, not the Map (the map starts with the Map page): wait for the app itself
  await page.waitForFunction(() => window.__store !== undefined);
  await openSettings(page);
  await expect(rows.getByRole('button', { name: /^Cruising speed/ })).toContainText('68 mph');
  await openAdvanced(page);
  await expect(rows.getByRole('button', { name: /^Gross vehicle weight/ })).toContainText('62,000 lb');
  await expect(rows.getByRole('button', { name: /^Typical fuel economy/ })).toContainText('7.5 mpg');
  // Reset asks first; Cancel keeps everything
  await rows.getByRole('button', { name: /^Reset truck settings to defaults/ }).click();
  await page.getByRole('dialog', { name: 'Reset truck settings?' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(rows.getByRole('button', { name: /^Gross vehicle weight/ })).toContainText('62,000 lb');
  await rows.getByRole('button', { name: /^Reset truck settings to defaults/ }).click();
  await page.getByRole('dialog', { name: 'Reset truck settings?' }).getByRole('button', { name: 'Reset' }).click();
  await expect(rows.getByRole('button', { name: /^Gross vehicle weight/ })).toContainText('55,000 lb');
  // and Undo puts them back
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows.getByRole('button', { name: /^Gross vehicle weight/ })).toContainText('62,000 lb');
});

test('truck page: a forecast that cannot finish the route shows no misleading numbers', async ({ page }) => {
  test.slow();
  await setup(page, true, 'ramp');
  await openTruck(page);
  await expect(page.locator('.tk-quality')).toContainText(/incomplete|missing|limited/i, { timeout: 30_000 });
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText('—');
  await expect(page.locator('[data-metric="totalFuel"]')).toHaveText('—');
  await push(page, 'Speed vs fuel');
  await expect(page.locator('[data-sentence]')).toContainText('could not finish');
  expect(await page.locator(NOW).innerText()).not.toMatch(/NaN|Infinity|undefined/);
});

test('truck page: no serious axe violations (all sections open) and targets are at least 44px', async ({ page }) => {
  test.slow();
  await setup(page);
  await openTruck(page);
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText(/^\d+\.\d$/, { timeout: 30_000 });
  const audit = async (scope: string): Promise<void> => {
    const res = await new AxeBuilder({ page }).include(scope).analyze();
    const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`), scope).toEqual([]);
  };
  await audit(NOW);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.ns-page[data-page="today"] :is(button, summary, input:not([type=checkbox]))')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ n: e.outerHTML.slice(0, 60), h: e.getBoundingClientRect().height }))
      .filter((x) => x.h < 43.5),
  );
  expect(small).toEqual([]);
  for (const name of ['Speed vs fuel', 'Compare routes', 'Diagnostics']) {
    await push(page, name);
    if (name === 'Compare routes') await page.getByText('Compare all speeds').click();
    await audit(NOW);
    await back(page);
  }
  await openSettings(page);
  await audit('.ns-page[data-page="settings"]');
  await openAdvanced(page);
  await expect(page.getByRole('heading', { name: 'Model parameters' })).toBeVisible();
  await audit('.ns-page[data-page="settings"]');
});

test('truck page screenshots (light and dark)', async ({ page }, info) => {
  test.slow();
  await setup(page);
  await openTruck(page);
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText(/^\d+\.\d$/, { timeout: 30_000 });
  await page.screenshot({ path: `tests/e2e/shots/fuel-now-${info.project.name}.png` });
  await push(page, 'Speed vs fuel');
  const normal = Number(await page.locator('#tk-speed').inputValue());
  await page.locator('#tk-speed').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-sentence]')).toContainText(`At ${normal - 5} mph`, { timeout: 30_000 });
  await page.screenshot({ path: `test-results/truck-${info.project.name}-light.png`, fullPage: false });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.screenshot({ path: `test-results/truck-${info.project.name}-dark.png`, fullPage: false });
});
