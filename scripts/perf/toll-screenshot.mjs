// Review screenshot of the toll comparison (13-inch iPad Pro landscape, browser emulation).
//   node scripts/perf/toll-screenshot.mjs http://localhost:4173 docs/review/after
// Routing uses the recorded Youngstown, OH → Jersey City, NJ fixtures; the standard request returns only the
// PA/NJ Turnpike route so the toll-avoiding candidate is added, as on a real tolled trip.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const DIR = process.argv[3] ?? 'docs/review/after';
mkdirSync(DIR, { recursive: true });
const fx = (n) => JSON.parse(readFileSync(`tests/fixtures/${n}`, 'utf8'));
const cors = { 'access-control-allow-origin': '*' };
const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH ?? '/opt/pw-browsers/chromium',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const theme of (process.env.THEMES ?? 'light').split(',')) {
  const context = await browser.newContext({
    viewport: { width: 1376, height: 1032 },
    deviceScaleFactor: 2,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  await context.route('**/valhalla1.openstreetmap.de/**', (r) => {
    const j = JSON.parse(new URL(r.request().url()).searchParams.get('json') ?? '{}');
    const avoid = j.costing_options?.truck?.exclude_tolls;
    const d = fx(avoid ? 'valhalla-yng-jc-notoll.json' : 'valhalla-yng-jc.json');
    return r.fulfill({ json: { trip: d.alternates[avoid ? 1 : 0].trip }, headers: cors });
  });
  await context.addInitScript((t) => {
    localStorage.setItem('ep:theme', t);
    localStorage.setItem('ep:safety-ack', '1');
  }, theme);
  const page = await context.newPage();
  await page.goto(`${BASE}/?debug`);
  await page.waitForFunction(() => window.__store && window.__map?.isStyleLoaded(), null, { timeout: 90_000 });
  await page.evaluate(() => {
    const s = window.__store;
    const start = { id: 'a', lngLat: [-80.6520161, 41.1035786], label: 'Youngstown, Ohio' };
    const end = { id: 'b', lngLat: [-74.047455, 40.7215682], label: 'Jersey City, New Jersey' };
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  });
  await page.waitForFunction(() => document.querySelectorAll('.rp-route').length === 2, null, { timeout: 60_000 });
  await page.locator('.toll-row').click();
  await page.getByLabel('Departure').fill('2026-12-09T10:00');
  await page.getByLabel('Departure').dispatchEvent('change');
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60_000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 4000));
  await page.locator('.toll-row').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: `${DIR}/${theme}-landscape-tolls.png` });
  await page.locator('.toll-charges').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: `${DIR}/${theme}-landscape-toll-charges.png` });
  await context.close();
}
await browser.close();
