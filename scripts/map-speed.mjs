// How much of the map the app loads, and when (WEEKS_TRIPS_PLAN Part 1). Run on a production build:
//   npm run build && npm run preview -- --port 4173 --strictPort &
//   node scripts/map-speed.mjs --label before [--out docs/review/MAP-SPEED.md] [--base http://localhost:4173]
// The network is mocked as in the e2e helpers; the basemap style is the saved OpenFreeMap "liberty" style
// (tests/fixtures/liberty-style.json) so the layer count is that of the real basemap. Three cases:
//   (a) the app opened on Today and left for 10 s; (b) the Map opened with the fixture route; (c) Satellite switched on.
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { chromium } from 'playwright';

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const BASE = arg('base', 'http://localhost:4173');
const LABEL = arg('label', 'run');
const OUT = arg('out', null);
const ROUTE = '/?map&debug&r=-74.17240,40.73566;-87.90647,43.03890&p=valhalla&u=i';

const fx = (n) => readFileSync(`tests/fixtures/${n}`);
const PNG = 'tests/fixtures/tiles/terrarium-flat-300m.png';
const cors = { 'access-control-allow-origin': '*' };

async function mock(page) {
  await page.route('**/tiles.openfreemap.org/**', (r) => {
    const u = r.request().url();
    if (/\/styles\//.test(u)) return r.fulfill({ body: fx('liberty-style.json'), contentType: 'application/json', headers: cors });
    if (/\/planet\/?$/.test(u))
      return r.fulfill({ json: { tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/planet/x/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }, headers: cors });
    if (/\.png$/.test(u)) return r.fulfill({ path: PNG, contentType: 'image/png', headers: cors });
    return r.fulfill({ status: 204, headers: cors }); // vector tiles, fonts, sprites: empty
  });
  for (const host of ['**/elevation-tiles-prod/**', '**/basemap.nationalmap.gov/**', '**/gis1.dot.illinois.gov/**'])
    await page.route(host, (r) => r.fulfill({ path: PNG, contentType: 'image/png', headers: cors }));
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => r.fulfill({ body: fx('valhalla-trip.json'), contentType: 'application/json', headers: cors }));
  await page.route('**/photon.komoot.io/**', (r) => r.fulfill({ body: fx('photon-reverse.json'), contentType: 'application/json', headers: cors }));
  await page.route('**/cbu.uz/**', (r) => r.fulfill({ json: [{ Ccy: 'USD', Nominal: '1', Rate: '1', Date: '01.01.2026' }], headers: cors }));
  await page.route('**/open.er-api.com/**', (r) => r.abort());
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, body: '' }));
}

const TILE_HOSTS = /tiles\.openfreemap\.org|elevation-tiles-prod|nationalmap\.gov|dot\.illinois\.gov/;

function kindOf(u) {
  const url = new URL(u);
  if (url.origin === new URL(BASE).origin) {
    if (/maplibre-gl-[^/]*\.js$/.test(url.pathname)) return 'MapLibre';
    if (/maplibre-gl-worker/.test(url.pathname)) return 'MapLibre worker';
    if (/contours/.test(url.pathname)) return 'contours code';
    return 'app';
  }
  if (/\/styles\//.test(u)) return 'style';
  if (/\/fonts\//.test(u)) return 'fonts';
  if (/sprite/.test(u)) return 'sprites';
  if (/terrarium/.test(u)) return 'terrain tiles';
  if (/USGSImagery/.test(u)) return 'satellite tiles';
  if (/USGSTopo/.test(u)) return 'topo tiles';
  if (/illinois/.test(u)) return 'IDOT tiles';
  if (/natural_earth|ne2/.test(u)) return 'relief raster';
  if (/openfreemap/.test(u)) return 'vector tiles';
  return url.host;
}

async function run(page, name, act) {
  const reqs = [];
  const on = (r) => reqs.push(r.url());
  page.on('request', on);
  await act();
  page.off('request', on);
  const byKind = {};
  for (const u of reqs) byKind[kindOf(u)] = (byKind[kindOf(u)] ?? 0) + 1;
  const map = await page.evaluate(() => {
    const m = window.__map;
    if (!m) return null;
    const st = m.getStyle();
    return { layers: st.layers.length, sources: Object.keys(st.sources).length, sourceIds: Object.keys(st.sources) };
  });
  return {
    name,
    requests: reqs.length,
    tileRequests: reqs.filter((u) => TILE_HOSTS.test(u)).length,
    maplibreRun: reqs.some((u) => /maplibre-gl-[^/]*\.js/.test(u)),
    byKind,
    map,
  };
}

const waitMap = (page) => page.waitForFunction(() => document.documentElement.dataset.mapReady === '1', null, { timeout: 30_000 });

const executablePath = process.env.PW_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox'] } : {});
const results = [];
{
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1180, height: 820 } });
  const page = await ctx.newPage();
  await mock(page);
  results.push(await run(page, '(a) opened on Today, 10 s', async () => {
    await page.goto(`${BASE}/?tab=today&debug`);
    await page.waitForTimeout(10_000);
  }));
  await ctx.close();
}
{
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1180, height: 820 } });
  const page = await ctx.newPage();
  await mock(page);
  results.push(await run(page, '(b) Map with the fixture route', async () => {
    await page.goto(`${BASE}${ROUTE}`);
    await waitMap(page);
    await page.waitForFunction(() => window.__store?.get().routeStatus === 'ready', null, { timeout: 30_000 });
    await page.waitForTimeout(5_000);
  }));
  results.push(await run(page, '(c) Satellite switched on', async () => {
    await page.evaluate(() => {
      const s = window.__store;
      s.set({ terrain: { ...s.get().terrain, basemap: 'satellite' } });
    });
    await page.waitForTimeout(5_000);
  }));
  await ctx.close();
}
await browser.close();

const assets = readdirSync('dist/assets').filter((f) => /\.(js|mjs|css)$/.test(f));
const size = (f) => statSync(`dist/assets/${f}`).size;
const html = readFileSync('dist/index.html', 'utf8');
const entry = html.match(/assets\/(index-[^"]+\.js)/)?.[1];
const kb = (b) => `${(b / 1024).toFixed(0)} KB`;
const mapChunks = assets.filter((f) => /^(maplibre-gl|boot-|contours-)/.test(f));

let md = `\n## ${LABEL} (${new Date().toISOString().slice(0, 10)})\n\n`;
md += '| Case | Requests | Tile requests | MapLibre fetched and run in this case | Layers | Sources | Requests by kind |\n|---|---|---|---|---|---|---|\n';
for (const r of results) {
  const kinds = Object.entries(r.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ');
  md += `| ${r.name} | ${r.requests} | ${r.tileRequests} | ${r.maplibreRun ? 'yes' : 'no'} | ${r.map?.layers ?? '—'} | ${r.map ? `${r.map.sources} (${r.map.sourceIds.join(', ')})` : '—'} | ${kinds} |\n`;
}
md += `\nEntry chunk \`${entry}\`: ${kb(size(entry))}. Map chunks: ${mapChunks.map((f) => `\`${f.replace(/-[\w-]{8}\./, '.')}\` ${kb(size(f))}`).join(' · ')}.\n`;
process.stdout.write(md);
if (OUT) appendFileSync(OUT, md);
