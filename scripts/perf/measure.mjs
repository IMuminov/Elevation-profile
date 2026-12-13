// Startup timing harness. Same fixtures, viewport and network latency for every build.
//   node scripts/perf/measure.mjs http://localhost:4173 out.json
// Scenarios: cold (fresh context), warm (second load in the same context), style-delayed (map style +8 s).
// All network is mocked (tests/fixtures); latencies below are fixed so runs are comparable.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const OUT = process.argv[3];
const RUNS = Number(process.env.RUNS ?? 3);
const LAT = { style: 150, photon: 250, valhalla: 800, tile: 40 };
const VIEWPORT = { width: 1376, height: 1032 }; // 13-inch iPad Pro, landscape (CSS px)
const fx = (n) => readFileSync(`tests/fixtures/${n}`);
const style = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eceae4' } }],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cors = { 'access-control-allow-origin': '*' };

const PROBE = `
  window.__perf = {};
  const tick = () => {
    const p = window.__perf, now = performance.now();
    const inp = document.querySelector('.route-panel input[role=combobox]');
    if (!p.planner && inp && !inp.disabled && inp.getBoundingClientRect().width > 0) p.planner = now;
    const m = window.__map;
    try { if (!p.map && m && m.isStyleLoaded() && m.loaded()) p.map = now; } catch {}
    try { if (!p.route && m && m.getSource('route') && m.querySourceFeatures('route').length) p.route = now; } catch {}
    const over = document.querySelector('.pp-chart .u-over');
    if (!p.profile && over && over.getBoundingClientRect().width > 50 &&
        window.__store && window.__store.get().profileStatus === 'ready') p.profile = now;
    if (!(p.planner && p.map && p.route && p.profile)) setTimeout(tick, 20);
  };
  tick();
`;

async function mock(context, styleDelay, counters) {
  await context.route('**/tiles.openfreemap.org/**', async (r) => {
    await sleep(styleDelay);
    return r.fulfill({ json: style, headers: cors });
  });
  await context.route('**/elevation-tiles-prod/terrarium/**', async (r) => {
    await sleep(LAT.tile);
    return r.fulfill({ body: fx('tiles/terrarium-ramp.png'), contentType: 'image/png', headers: cors });
  });
  await context.route('**/photon.komoot.io/**', async (r) => {
    await sleep(LAT.photon);
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    const body = /jersey/i.test(q) ? fx('photon-jerseycity.json') : fx('photon-youngstown.json');
    return r.fulfill({ body, contentType: 'application/json', headers: cors });
  });
  await context.route('**/valhalla1.openstreetmap.de/**', async (r) => {
    const j = JSON.parse(new URL(r.request().url()).searchParams.get('json') ?? '{}');
    // the deliberate toll-avoiding candidate is counted apart from the standard request (duplicates are the bug)
    if (j.costing_options?.truck?.exclude_tolls) counters.avoid = (counters.avoid ?? 0) + 1;
    else counters.routing++;
    await sleep(LAT.valhalla);
    const name = j.costing_options?.truck?.exclude_tolls ? 'valhalla-yng-jc-notoll.json' : 'valhalla-yng-jc.json';
    return r.fulfill({ body: fx(name), contentType: 'application/json', headers: cors });
  });
  await context.route('**/gis1.dot.illinois.gov/**', (r) => r.fulfill({ status: 204, headers: cors }));
}

async function pick(page, nth, text) {
  const input = page.locator('.route-panel input[role=combobox]').nth(nth);
  await input.click();
  await input.fill(text);
  const opt = page.locator('.sb-list [role=option]', { hasText: text }).first();
  await opt.waitFor({ state: 'visible', timeout: 30_000 });
  await opt.click();
  // A late suggestion response can reopen the list (baseline bug); dismiss it the same way in every build.
  await sleep(600);
  if (await page.locator('.sb-list:not([hidden])').count()) await page.keyboard.press('Escape');
}

async function once(browser, scenario) {
  const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block' });
  const counters = { routing: 0 };
  await mock(context, scenario === 'style-delayed' ? 8000 + LAT.style : LAT.style, counters);
  await context.addInitScript(() => localStorage.clear());
  const page = await context.newPage();
  if (scenario === 'warm') {
    await page.goto(`${BASE}/?debug`);
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60_000 });
    counters.routing = 0;
    counters.avoid = 0;
  }
  await page.addInitScript(PROBE);
  await page.goto(`${BASE}/?debug`);
  await page.waitForFunction(() => window.__perf?.planner, null, { timeout: 60_000 });
  const typedAt = await page.evaluate(() => performance.now());
  await pick(page, 0, 'Youngstown');
  await pick(page, 1, 'Jersey City');
  // the route is asked for as soon as both ends are set (there is no Route button)
  const submittedAt = await page.evaluate(() => performance.now());
  await page.waitForFunction(() => window.__perf?.route && window.__perf?.profile && window.__perf?.map, null, {
    timeout: 90_000,
  });
  await sleep(1500); // let any duplicate request show up
  const p = await page.evaluate(() => window.__perf);
  const labels = await page.evaluate(() =>
    [...document.querySelectorAll('.route-panel input[role=combobox]')].map((i) => i.value),
  );
  await context.close();
  const r = (v) => Math.round(v);
  return {
    planner: r(p.planner),
    map: r(p.map),
    route: r(p.route),
    profile: r(p.profile),
    typedAt: r(typedAt),
    submittedAt: r(submittedAt),
    routingRequests: counters.routing,
    tollAvoidRequests: counters.avoid ?? 0,
    inputsKept: labels.every((v) => v.length > 0),
  };
}

const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH ?? '/opt/pw-browsers/chromium',
  args: ['--no-sandbox'],
});
const result = { base: BASE, viewport: VIEWPORT, latencyMs: LAT, runs: RUNS, scenarios: {} };
for (const scenario of ['cold', 'warm', 'style-delayed']) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await once(browser, scenario));
  const med = (k) => [...runs.map((x) => x[k])].sort((a, b) => a - b)[Math.floor(runs.length / 2)];
  result.scenarios[scenario] = {
    medianMs: { planner: med('planner'), map: med('map'), route: med('route'), profile: med('profile') },
    routingRequests: runs.map((x) => x.routingRequests),
    inputsKept: runs.every((x) => x.inputsKept),
    runs,
  };
  // eslint-disable-next-line no-console
  console.log(scenario, JSON.stringify(result.scenarios[scenario].medianMs), 'routing', result.scenarios[scenario].routingRequests);
}
await browser.close();
if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 2));
