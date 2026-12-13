import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockMapNetwork } from './helpers';

async function open(page: Page): Promise<void> {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await page.goto('/?map&debug');
  await expect(page.locator('html')).toHaveAttribute('data-map-ready', '1', { timeout: 15_000 });
}

const vis = (page: Page, id: string) =>
  page.evaluate((l) => (window.__map!.getLayer(l) ? window.__map!.getLayoutProperty(l, 'visibility') ?? 'visible' : 'missing'), id);

for (const size of [{ width: 390, height: 844 }, { width: 1180, height: 820 }]) {
  test(`one button flips Map ⇄ Satellite, kept between visits (${size.width}×${size.height})`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    if (size.width > 600) await page.evaluate(() => window.__store!.set({ elevationExpanded: false }));
    else await page.evaluate(() => window.__store!.set({ mapMode: 'route' }));
    // nothing else to set: no options panel, no theme button on the map
    await expect(page.getByRole('button', { name: 'Terrain options' })).toHaveCount(0);
    await expect(page.locator('.terrain-ctrl .theme-toggle')).toHaveCount(0);
    const look = page.locator('.terrain-ctrl .map-look');
    await expect(look).toHaveText('Satellite');
    await expect(look).toHaveAttribute('aria-pressed', 'false');
    expect(await vis(page, 'imagery-satellite')).toBe('none');
    expect(await vis(page, 'elevation-tint')).toBe('visible');
    expect(await vis(page, 'hillshade')).toBe('visible');
    for (const gone of ['imagery-topo', 'idot-restrictions', 'contour-lines']) expect(await vis(page, gone)).toBe('missing');

    // 44 px targets on a phone (coarse pointer), and the label fits
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    const box = await look.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(coarse ? 43.5 : 33.5);

    await look.click();
    await expect(look).toHaveText('Map');
    await expect(look).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => vis(page, 'imagery-satellite')).toBe('visible');
    expect(await vis(page, 'elevation-tint')).toBe('none');
    expect(await vis(page, 'hillshade')).toBe('none');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-map-ready', '1', { timeout: 15_000 });
    await expect.poll(() => vis(page, 'imagery-satellite')).toBe('visible');
    if (size.width > 600) await page.evaluate(() => window.__store!.set({ elevationExpanded: false }));
    else await page.evaluate(() => window.__store!.set({ mapMode: 'route' }));
    await page.locator('.terrain-ctrl .map-look').click();
    await expect.poll(() => vis(page, 'elevation-tint')).toBe('visible');
    expect(await vis(page, 'imagery-satellite')).toBe('none');
  });
}

test('Satellite hides the basemap fills and keeps its roads; the lean basemap has no buildings or POIs', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await mockMapNetwork(page);
  // the real basemap style (saved copy), so its layers are there to check
  await page.route('**/tiles.openfreemap.org/styles/**', (r) =>
    r.fulfill({ body: readFileSync('tests/fixtures/liberty-style.json'), contentType: 'application/json' }),
  );
  await page.route('**/tiles.openfreemap.org/planet**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('/?map&debug');
  await expect(page.locator('html')).toHaveAttribute('data-map-ready', '1', { timeout: 15_000 });
  await page.waitForFunction(() => window.__map!.getLayer('road_motorway') != null, null, { timeout: 15_000 });
  const ids = await page.evaluate(() => window.__map!.getStyle().layers.map((l) => l.id));
  for (const gone of ['building', 'building-3d', 'poi_r1', 'airport', 'natural_earth', 'road_path_pedestrian']) expect(ids).not.toContain(gone);
  expect(await page.evaluate(() => window.__map!.getSource('ne2_shaded') == null)).toBe(true);
  await page.evaluate(() => window.__store!.set({ terrain: { ...window.__store!.get().terrain, basemap: 'satellite' } }));
  await expect.poll(() => vis(page, 'imagery-satellite')).toBe('visible');
  const kinds = await page.evaluate(() => {
    const m = window.__map!;
    const ls = m.getStyle().layers.filter((l) => /^(landcover|road_motorway$)/.test(l.id));
    return Object.fromEntries(ls.map((l) => [l.id, m.getLayoutProperty(l.id, 'visibility') ?? 'visible']));
  });
  expect(Object.keys(kinds).length).toBeGreaterThan(1);
  for (const [id, v] of Object.entries(kinds)) expect(v, id).toBe(id.startsWith('road') ? 'visible' : 'none');
});

test('3D starts off after the update; an old six-look save opens on the Map look', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('ep:settings:v1', JSON.stringify({ terrain: { enabled3d: true, exaggeration: 7, tintOpacity: 0.5, hillshade: false, basemap: 'atlas', immersiveBasemap: 'topo' }, exagSchema: 4, roadPalette: true }));
  });
  await open(page);
  expect(await page.evaluate(() => window.__store!.get().terrain)).toEqual({ enabled3d: false, basemap: 'map' });
  expect(await page.evaluate(() => window.__map!.getTerrain())).toBeNull();
  expect(await page.evaluate(() => window.__map!.getSource('dem-terrain') == null)).toBe(true);
});

test('the app opened on Today runs no MapLibre and asks for no tile for 10 s', async ({ page }) => {
  test.setTimeout(40_000);
  await mockMapNetwork(page);
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.goto('/?tab=today&debug');
  await page.waitForTimeout(10_000);
  expect(urls.filter((u) => /maplibre-gl/.test(u))).toEqual([]);
  expect(urls.filter((u) => /tiles\.openfreemap\.org|elevation-tiles-prod|nationalmap\.gov|dot\.illinois\.gov/.test(u))).toEqual([]);
  expect(await page.evaluate(() => window.__map == null)).toBe(true);
});

// Owner, 2026-12-13: the map's buttons were "all over the place, different size, and some have a bug on the background
// colour" (MapLibre's white, 4 px groups won over the theme; the look group was wider, its buttons rounded inside it).
test('every control group on the map has one width, one corner, the theme\'s surface; only 3D is filled when on', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.evaluate(() => window.__store!.set({ mapMode: 'route' }));
  const groups = () => page.evaluate(() => [...document.querySelectorAll('.maplibregl-ctrl-group, .maplibregl-ctrl-attrib.maplibregl-compact')].map((e) => {
    const cs = getComputedStyle(e);
    return { cls: e.className, w: Math.round(e.getBoundingClientRect().width), r: cs.borderTopLeftRadius, bg: cs.backgroundColor };
  }));
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; window.dispatchEvent(new Event('ep:theme')); }, theme);
    const g = await groups();
    const boxes = g.filter((x) => x.cls.includes('ctrl-group'));
    expect(boxes.length, theme).toBeGreaterThanOrEqual(3);
    expect(new Set(boxes.map((x) => x.w)).size, `${theme} widths ${JSON.stringify(boxes)}`).toBe(1);
    expect(new Set(boxes.map((x) => x.r)).size, theme).toBe(1);
    expect(new Set(g.map((x) => x.bg)).size, `${theme} surfaces ${JSON.stringify(g)}`).toBe(1);
    if (theme === 'dark') expect(g[0]!.bg).not.toBe('rgb(255, 255, 255)');
  }
  const t = await page.evaluate(() => window.__store!.get().terrain);
  await page.evaluate((x) => window.__store!.set({ terrain: { ...x, basemap: 'satellite', enabled3d: true } }), t);
  const fill = (sel: string) => page.locator(sel).evaluate((e) => getComputedStyle(e).backgroundColor);
  await expect.poll(() => fill('.terrain-ctrl .terrain-3d')).not.toBe(await fill('.terrain-ctrl .map-look'));
  expect(await fill('.terrain-ctrl .map-look')).toBe('rgba(0, 0, 0, 0)');
});
