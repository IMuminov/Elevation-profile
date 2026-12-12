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
  test(`Map · Shaded · Swiss · Atlas · Satellite · Topo in the terrain options, kept between visits (${size.width}×${size.height})`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    if (size.width > 600) await page.evaluate(() => window.__store!.set({ elevationExpanded: false }));
    const options = page.getByRole('button', { name: 'Terrain options' });
    await options.click();
    const group = page.getByRole('group', { name: 'Map style' });
    await expect(group.getByRole('button')).toHaveText(['Map', 'Shaded', 'Swiss', 'Atlas', 'Satellite', 'Topo']);
    await expect(group.getByRole('button', { name: 'Map' })).toHaveAttribute('aria-pressed', 'true');
    expect(await vis(page, 'imagery-satellite')).toBe('none');
    expect(await vis(page, 'elevation-tint')).toBe('visible');

    // relief looks: the shading re-painted; Atlas colours the land by height
    const method = () => page.evaluate(() => window.__map!.getPaintProperty('hillshade', 'hillshade-method') ?? 'standard');
    await group.getByRole('button', { name: 'Shaded' }).click();
    await expect.poll(method).toBe('multidirectional');
    expect(await vis(page, 'elevation-tint')).toBe('none');
    expect(await vis(page, 'hillshade')).toBe('visible');
    await expect(page.getByLabel('Hillshade')).toBeDisabled();
    await group.getByRole('button', { name: 'Swiss' }).click();
    await expect.poll(method).toBe('igor');
    await group.getByRole('button', { name: 'Atlas' }).click();
    await expect.poll(() => vis(page, 'elevation-tint')).toBe('visible');
    expect(await method()).toBe('multidirectional');
    await group.getByRole('button', { name: 'Map' }).click();
    await expect.poll(method).toBe('standard');
    await expect(page.getByLabel('Hillshade')).toBeEnabled();

    await group.getByRole('button', { name: 'Satellite' }).click();
    await expect.poll(() => vis(page, 'imagery-satellite')).toBe('visible');
    expect(await vis(page, 'elevation-tint')).toBe('none');
    expect(await vis(page, 'hillshade')).toBe('none');
    await expect(page.getByLabel(/Color tint/)).toBeDisabled();
    // the basemap's land fills go under the photos; roads stay
    const kinds = await page.evaluate(() => {
      const m = window.__map!;
      const ls = m.getStyle().layers.filter((l) => /^(landcover|road_motorway$)/.test(l.id));
      return Object.fromEntries(ls.map((l) => [l.id, m.getLayoutProperty(l.id, 'visibility') ?? 'visible']));
    });
    for (const [id, v] of Object.entries(kinds)) expect(v, id).toBe(id.startsWith('road') ? 'visible' : 'none');

    await group.getByRole('button', { name: 'Topo' }).click();
    await expect.poll(() => vis(page, 'imagery-topo')).toBe('visible');
    expect(await vis(page, 'imagery-satellite')).toBe('none');
    expect(await vis(page, 'hillshade')).toBe('visible');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-map-ready', '1', { timeout: 15_000 });
    await expect.poll(() => vis(page, 'imagery-topo')).toBe('visible');
    if (size.width > 600) await page.evaluate(() => window.__store!.set({ elevationExpanded: false }));
    await page.getByRole('button', { name: 'Terrain options' }).click();
    await page.getByRole('group', { name: 'Map style' }).getByRole('button', { name: 'Map' }).click();
    await expect.poll(() => vis(page, 'elevation-tint')).toBe('visible');
    expect(await vis(page, 'imagery-topo')).toBe('none');
  });
}

test('the exaggeration slider starts at 1.5× and has half steps that reach the 3D terrain', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole('button', { name: 'Terrain options' }).click();
  const slider = page.getByLabel(/Exaggeration/);
  const shown = page.locator('output[for="terrain-exag"]');
  await expect(slider).toHaveAttribute('step', '0.5');
  await expect(shown).toHaveText('1.5×');
  await expect.poll(() => page.evaluate(() => window.__map!.getTerrain()?.exaggeration)).toBe(1.5);
  await slider.fill('2.5');
  await expect(shown).toHaveText('2.5×');
  await expect.poll(() => page.evaluate(() => window.__map!.getTerrain()?.exaggeration)).toBe(2.5);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-map-ready', '1', { timeout: 15_000 });
  expect(await page.evaluate(() => window.__store!.get().terrain.exaggeration)).toBe(2.5);
});
