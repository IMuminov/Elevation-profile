import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTab, mockGeocodeAndRoute, mockMapNetwork, openDataItem, settled } from './helpers';

// Colour schemes (design Part 9): six token sets, each day and night. "Now" is Wed 2026-12-09 10:00 in New York.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const SCHEMES = ['instrument', 'paper', 'roadsign', 'carnival', 'ink'] as const;
// the four pages, and Weeks' screens that hold what the Trips and Money pages held (docs/WEEKS_TRIPS_PLAN.md Part 12)
// made-up fill-ups for the Log page: two states, and enough of them for the trend, the arrows and an "over" and an "under"
const FUELUPS = [3.8, 3.7, 3.9, 3.6, 3.5, 3.4].map((p, i) => ({ id: `S${i}`, gallons: 100, pricePerGal: p, totalUsd: p * 100, odometer: 700 - i * 8, when: `2026-11-${10 + i * 3}T08:00`, whenIsNow: false, location: { lat: null, lng: null, label: i % 2 ? 'Tulsa, OK' : 'Joplin, MO' }, addedAt: `2026-11-${10 + i * 3}T14:00:00Z` }));
const PAGES = ['today', 'weeks', 'weeks-trip', 'weeks-data', 'log', 'settings', 'map'] as const;
const base = { broker: 'MADE-UP FREIGHT', weight: null, equipment: null, commodity: null, addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z' };
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
const JC = '100 TEST RD JERSEY CITY, NJ 07097';
const OC = '500 E SAMPLE AVE OAK CREEK, WI 53154';
const LIVE = { ...base, id: 'T1', loadNo: 'T1', rate: 2400, pickup: stopOf('12-08-2026 08:00', JC, '07097'), delivery: stopOf('12-10-2026 18:00', OC, '53154'), miles: { deadhead: 0, loaded: 870, total: 870 } };
const NORATE = { ...base, id: 'T2', loadNo: 'T2', rate: null, pickup: stopOf('12-11-2026', OC, '53154'), delivery: stopOf('12-12-2026', JC, '07097'), miles: { deadhead: 0, loaded: 870, total: 870 } };

async function boot(page: Page, path = '/?debug', scheme?: string): Promise<void> {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' };
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.addInitScript((s) => {
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
    localStorage.setItem('ep:safety-ack', '1');
    if (s && !localStorage.getItem('ep:scheme')) localStorage.setItem('ep:scheme', s);
  }, scheme ?? '');
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${API}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [LIVE, NORATE], fuelups: FUELUPS }) });
  });
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(path);
}

const setTheme = (page: Page, theme: 'light' | 'dark') => page.evaluate((t) => {
  document.documentElement.dataset.theme = t;
  window.dispatchEvent(new Event('ep:theme'));
}, theme);

for (const scheme of SCHEMES) {
  test(`${scheme}: every page is axe clean, day and night`, async ({ page }) => {
    test.slow();
    await boot(page, '/?debug', scheme);
    await expect(page.locator('html')).toHaveAttribute('data-scheme', scheme);
    await expect(page.locator('.ns-page[data-page="today"]')).toContainText(/Week\s*\$/);
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(page, theme);
      for (const tab of PAGES) {
        const weeks = page.locator('.ns-page[data-page="weeks"]');
        if (tab === 'weeks-trip') {
          await weeks.getByRole('tab', { name: 'Trips', exact: true }).click();
          await weeks.locator('.wk-card[data-trip="T1"]').first().click();
          await expect(weeks.locator('.wk-trip[data-trip="T1"]')).toBeVisible();
        } else if (tab === 'weeks-data') {
          await goTab(page, 'today'); // leaving Weeks drops its pushed screens
          await openDataItem(page, 'Fill-ups');
        } else {
          await goTab(page, tab);
          // the page has loaded (Today has no large title since 2026-12-17: its live card instead; Weeks none since
          // 2026-12-18: its tabs, and each of its three views is checked)
          if (tab === 'weeks') {
            for (const [seg, ready] of [['Week', '.wk-hero'], ['Month', '.wk-cal'], ['Trips', '.wk-rail']] as const) {
              await weeks.getByRole('tab', { name: seg, exact: true }).click();
              await expect(weeks.locator(ready)).toBeVisible();
              await settled(page);
              const rv = await new AxeBuilder({ page }).include('.ns-page[data-page="weeks"]').analyze();
              expect(rv.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${scheme} ${theme} weeks ${seg}`).toEqual([]);
            }
          } else if (tab === 'today') await expect(page.locator('.ns-page[data-page="today"] .td-body')).toBeVisible();
          else if (tab !== 'map') await expect(page.locator(`.ns-page[data-page="${tab}"] h1`).first()).toBeVisible();
        }
        await settled(page);
        // the Map page is checked for colour only (its landmarks are layout.spec's subject); the map canvas is not ours to colour
        // (the small title in a page's top bar is invisible until the page is scrolled)
        await settled(page);
        const axe = new AxeBuilder({ page }).exclude('.maplibregl-canvas-container').exclude('.maplibregl-ctrl-attrib').exclude('[data-collapsed="false"] > .ns-topbar-title');
        const r = await (tab === 'map' ? axe.withRules(['color-contrast']) : axe).analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${scheme} ${theme} ${tab}`).toEqual([]);
      }
      await page.screenshot({ path: `test-results/scheme-${scheme}-${theme}.png` });
    }
  });
}

test('Settings → Colour scheme: a sheet with one swatch row per scheme; the choice applies at once and is kept', async ({ page }) => {
  await boot(page, '/?tab=settings&debug');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-scheme', 'instrument'); // the default
  const settings = page.locator('.ns-page[data-page="settings"]');
  await expect(settings.getByRole('button', { name: /^Night mode/ })).toBeVisible();
  const rowBtn = settings.getByRole('button', { name: /^Colour scheme/ });
  await expect(rowBtn).toContainText('Calm');
  await rowBtn.click();
  const sheet = page.getByRole('dialog', { name: 'Colour scheme' });
  await expect(sheet.getByRole('button')).toHaveCount(SCHEMES.length + 1); // five schemes and Close
  await expect(sheet.getByRole('switch', { name: /Classic grade colours/ })).toBeVisible(); // and the grade colours under them
  await expect(sheet.getByRole('button', { name: /^Calm/ })).toHaveAttribute('aria-pressed', 'true');
  // each row shows its own colours, day and night, whatever scheme the app is in
  const strips = sheet.getByRole('button', { name: /^Paper/ }).locator('.ns-swatches');
  await expect(strips).toHaveCount(2);
  const pageColour = (i: number) => strips.nth(i).locator('.ns-swatch').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await pageColour(0)).toBe('rgb(247, 242, 231)');
  expect(await pageColour(1)).toBe('rgb(16, 20, 25)');
  for (const b of await sheet.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await sheet.getByRole('button', { name: /^Carnival/ }).click();
  await expect(sheet).toBeHidden();
  await expect(html).toHaveAttribute('data-scheme', 'carnival');
  await expect(settings.getByRole('button', { name: /^Colour scheme/ })).toContainText('Carnival');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--c-primary').trim())).toBe('#c81e66');
  // Night mode (a sheet: Match device, Day, Night) picks the scheme's night set
  await settings.getByRole('button', { name: /^Night mode/ }).click();
  await page.getByRole('dialog', { name: 'Night mode' }).getByRole('button', { name: /^Night/ }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--c-bg').trim())).toBe('#15102e');
  // the browser bar follows the scheme's page colour
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#15102e');

  await page.reload();
  await expect(html).toHaveAttribute('data-scheme', 'carnival');
  await expect(html).toHaveAttribute('data-theme', 'dark');
});

test('Grade colours: the scheme has its own; the classic green-to-red is a switch in any scheme', async ({ page }) => {
  await boot(page, '/?tab=settings&debug', 'ink');
  const grade = (k: number) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(`--grade-${n}`).trim(), k);
  const hatch = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--grade-hatch').trim());
  expect(await grade(5)).toMatch(/^#111(111)?$/);
  expect(await hatch()).toBe('1'); // Ink has no hue: the steepest class is hatched too
  const openSchemes = () => page.locator('.ns-page[data-page="settings"]').getByRole('button', { name: /^Colour scheme/ }).click();
  await openSchemes();
  const sw = page.getByRole('dialog', { name: 'Colour scheme' }).getByRole('switch', { name: /Classic grade colours/ });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(page.locator('html')).toHaveAttribute('data-grades', 'classic');
  expect(await grade(1)).toBe('#2e7d32');
  expect(await grade(5)).toBe('#c62828');
  expect(await hatch()).toBe('0');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-grades', 'classic');
  await openSchemes();
  await expect(sw).toHaveAttribute('aria-checked', 'true');

  // by night too, in every scheme (audit B3: the night sets used to out-weigh classic for the five steepness colours)
  const token = (name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  for (const scheme of SCHEMES) {
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate(([sc, th]) => { document.documentElement.dataset.scheme = sc; document.documentElement.dataset.theme = th; }, [scheme, theme] as const);
      expect([await grade(1), await grade(3), await grade(5), await hatch()], `${scheme} ${theme}`).toEqual(['#2e7d32', '#fbc02d', '#c62828', '0']);
      expect(await token('--grade-climb'), `${scheme} ${theme}`).toBe(theme === 'dark' ? '#ff7b72' : '#c62828');
    }
  }
});

test('a stored night scheme is in place before the app script runs (no flash of the default day colours)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ep:appearance', 'dark');
    localStorage.setItem('ep:scheme', 'carnival');
    localStorage.setItem('ep:grades', 'classic');
  });
  // the app's scripts come back empty: only index.html's inline script can have set the attributes
  await page.route('**/assets/*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/?debug', { waitUntil: 'domcontentloaded' });
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveAttribute('data-scheme', 'carnival');
  await expect(html).toHaveAttribute('data-grades', 'classic');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#15102e');
});

test('a stored night still works, and the route line on the map follows the scheme', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('ep:appearance')) localStorage.setItem('ep:appearance', 'dark'); });
  await boot(page, '/?tab=map&debug');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'instrument');
  await expect.poll(() => page.evaluate(() => window.__store!.get().routes.length), { timeout: 30_000 }).toBeGreaterThan(0);
  const line = () => page.evaluate(() => String(window.__map!.getPaintProperty('route-line', 'line-color')));
  const token = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--map-route').trim());
  await expect.poll(line).toBe(await token());
  await page.evaluate(() => { localStorage.setItem('ep:scheme', 'ink'); document.documentElement.dataset.scheme = 'ink'; document.documentElement.dataset.theme = 'light'; window.dispatchEvent(new Event('ep:theme')); });
  expect(await token()).toMatch(/^#111(111)?$/);
  await expect.poll(line).toBe(await token());
});

test('Match device (the default): night comes and goes with the phone\'s or iPad\'s own dark mode, live; Night mode by hand stops it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await boot(page, '/?tab=settings&debug');
  const html = page.locator('html');
  const settings = page.locator('.ns-page[data-page="settings"]');
  const night = settings.getByRole('button', { name: /^Night mode/ });
  const choose = async (name: RegExp) => { await night.click(); await page.getByRole('dialog', { name: 'Night mode' }).getByRole('button', { name }).click(); };
  await expect(night).toContainText('Auto');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' }); // the device goes dark with the app open
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(night).toContainText('Auto');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', /^#000(000)?$/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).toHaveAttribute('data-theme', 'light');
  // Night by hand: Match device turns off, and the device no longer moves it
  await choose(/^Night/);
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(night).toContainText('On');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // Match device back on: the device's light again
  await choose(/^Match device/);
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveAttribute('data-theme', 'dark');
});
