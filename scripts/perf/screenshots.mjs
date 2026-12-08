// Review screenshots on a 13-inch iPad Pro viewport (browser emulation, not a physical device).
//   node scripts/perf/screenshots.mjs http://localhost:4173 docs/review/before
// Basemap and terrain come from the live tile servers; geocoding and routing use the recorded
// Youngstown, OH → Jersey City, NJ fixtures so every build gets the same route.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const DIR = process.argv[3] ?? 'docs/review/after';
const THEMES = (process.env.THEMES ?? 'light').split(',');
mkdirSync(DIR, { recursive: true });
const fx = (n) => readFileSync(`tests/fixtures/${n}`);
const cors = { 'access-control-allow-origin': '*' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH ?? '/opt/pw-browsers/chromium',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const theme of THEMES) {
  for (const [name, viewport] of [
    ['landscape', { width: 1376, height: 1032 }],
    ['portrait', { width: 1032, height: 1376 }],
    ['splitview', { width: 678, height: 1032 }],
  ]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' });
    await context.route('**/photon.komoot.io/**', (r) => {
      const q = new URL(r.request().url()).searchParams.get('q') ?? '';
      return r.fulfill({
        body: /jersey/i.test(q) ? fx('photon-jerseycity.json') : fx('photon-youngstown.json'),
        contentType: 'application/json',
        headers: cors,
      });
    });
    await context.route('**/valhalla1.openstreetmap.de/**', (r) => {
      const j = JSON.parse(new URL(r.request().url()).searchParams.get('json') ?? '{}');
      const f = j.costing_options?.truck?.exclude_tolls ? 'valhalla-yng-jc-notoll.json' : 'valhalla-yng-jc.json';
      return r.fulfill({ body: fx(f), contentType: 'application/json', headers: cors });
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
    await page.waitForFunction(() => window.__store.get().profileStatus === 'ready', null, { timeout: 90_000 });
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60_000 }).catch(() => {});
    await sleep(4000);
    await page.screenshot({ path: `${DIR}/${theme}-${name}-planning.png` });
    // simulated drive
    const sim = page.getByRole('button', { name: 'Simulate' });
    if (await sim.count()) {
      await sim.first().click();
      const ack = page.getByRole('button', { name: 'I understand' });
      if (await ack.count()) await ack.click();
      const speed = page.getByLabel('Simulation speed');
      if (await speed.count()) await speed.selectOption('60').catch(() => {});
      await page.evaluate(() => {
        const s = window.__store.get();
        // jump to the Allegheny climb so the grade readings are non-trivial
        window.__live?.seek?.(s.profile.stats.totalDistance * 0.42);
      });
      await sleep(9000);
      await page.screenshot({ path: `${DIR}/${theme}-${name}-driving.png` });
    }
    await context.close();
  }
}
await browser.close();
