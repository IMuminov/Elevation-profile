import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fuelView, mockGeocodeAndRoute, mockMapNetwork, showMode, waitForProfile } from './helpers';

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

const openTruck = async (page: Page) => {
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Fuel' }).click();
  await expect(page.locator('.truck-page')).toBeVisible();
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
  await expect(page.getByText('Estimated', { exact: true })).toBeVisible();
  const text = (await page.locator('.truck-page').innerText()) ?? '';
  expect(text).not.toMatch(/NaN|Infinity|undefined/);

  // switching keeps the route and does not reload the page
  const stillThere = await page.evaluate(() => JSON.stringify(window.__store!.get().routes[0]?.distance));
  expect(stillThere).toBe(routeBefore);
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' }).click();
  await expect(page.locator('.truck-page')).toBeHidden();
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
  // the detailed comparison is collapsed by default and has a table when opened
  await expect(page.locator('.tk-compare table')).toBeHidden();
  await page.locator('.fp-more > summary').click(); // the comparison sits under Details
  await page.getByText('Compare all speeds').click();
  await expect(page.locator('.tk-table tbody tr').first()).toBeVisible();
  expect(await page.locator('.tk-table tbody tr').count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator('.tk-table tbody tr td:nth-child(4)').first()).toHaveText(/^\$/); // cost at the fill-up price
  await expect(page.locator('.tk-table tr.selected')).toHaveCount(1);
});

test('truck page: three ordinary settings validate and persist after reload; no diesel price field', async ({ page }) => {
  await setup(page, false);
  await openTruck(page);
  await expect(page.locator('.tk-empty')).toContainText("Open a load's route on the Map");
  await fuelView(page, 'Truck');
  await page.locator('#tk-f-weight').fill('62000');
  await page.locator('#tk-f-weight').press('Tab');
  await page.locator('#tk-f-mpg').fill('7.5');
  await page.locator('#tk-f-mpg').press('Tab');
  await page.locator('#tk-f-cruise').fill('68');
  await page.locator('#tk-f-cruise').press('Tab');
  await expect(page.locator('#tk-f-price')).toHaveCount(0); // the price comes from the fill-ups
  // invalid input is rejected with a message and is not saved
  await page.locator('#tk-f-weight').fill('5');
  await page.locator('#tk-f-weight').press('Tab');
  await expect(page.locator('#tk-f-weight-msg')).toContainText('between');
  await page.locator('#tk-f-weight').fill('62000');
  await page.locator('#tk-f-weight').press('Tab');

  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  await openTruck(page);
  await fuelView(page, 'Truck');
  await expect(page.locator('#tk-f-weight')).toHaveValue('62000');
  await expect(page.locator('#tk-f-mpg')).toHaveValue('7.5');
  await expect(page.locator('#tk-f-cruise')).toHaveValue('68');
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(page.locator('#tk-f-weight')).toHaveValue('55000');
});

test('truck page: a forecast that cannot finish the route shows no misleading numbers', async ({ page }) => {
  test.slow();
  await setup(page, true, 'ramp');
  await openTruck(page);
  await expect(page.locator('.tk-quality')).toContainText(/incomplete|missing|limited/i, { timeout: 30_000 });
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText('—');
  await expect(page.locator('[data-metric="totalFuel"]')).toHaveText('—');
  await expect(page.locator('[data-sentence]')).toContainText('could not finish');
  expect(await page.locator('.truck-page').innerText()).not.toMatch(/NaN|Infinity|undefined/);
});

test('truck page: no serious axe violations (all sections open) and targets are at least 44px', async ({ page }) => {
  test.slow();
  await setup(page);
  await openTruck(page);
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText(/^\d+\.\d$/, { timeout: 30_000 });
  await page.locator('.fp-more > summary').click(); // Details
  for (const t of ['Compare all speeds', 'Diagnostics']) await page.getByText(t, { exact: true }).click();
  await fuelView(page, 'Truck');
  await page.getByText('Advanced', { exact: true }).click();
  const res = await new AxeBuilder({ page }).include('.truck-page').analyze();
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.truck-page button, .truck-page summary, .truck-page input:not([type=checkbox])')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ n: e.outerHTML.slice(0, 60), h: e.getBoundingClientRect().height }))
      .filter((x) => x.h < 43.5),
  );
  expect(small).toEqual([]);
});

test('truck page screenshots (light and dark)', async ({ page }, info) => {
  test.slow();
  await setup(page);
  await openTruck(page);
  await expect(page.locator('[data-metric="tripMpg"]')).toHaveText(/^\d+\.\d$/, { timeout: 30_000 });
  const normal = Number(await page.locator('#tk-speed').inputValue());
  await page.locator('#tk-speed').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-sentence]')).toContainText(`At ${normal - 5} mph`, { timeout: 30_000 });
  await page.screenshot({ path: `test-results/truck-${info.project.name}-light.png`, fullPage: false });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.screenshot({ path: `test-results/truck-${info.project.name}-dark.png`, fullPage: false });
});
