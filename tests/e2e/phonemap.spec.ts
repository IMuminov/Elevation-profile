// The Map's camera on a phone, where the stops card covers the top of the map and the bottom sheet its bottom
// (the map's padding). Two bugs: a new route was never zoomed to (the sheet's padding jump cancelled the fit,
// src/map/fitKeeper.ts), and while driving the truck sat under the sheet (src/map/travel.ts followOffsetY).
import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, showMode, startDriving, waitForProfile } from './helpers';

const A: [number, number] = [-74.1724, 40.7357];
const B: [number, number] = [-87.9065, 43.035];

async function open(page: Page): Promise<void> {
  test.skip(test.info().project.name !== 'mobile-chromium', 'the phone layout: card and sheet over the map');
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1'));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?map&debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  // 3D terrain is irrelevant here, and the follow camera over it is slow with software WebGL
  await page.evaluate(() => {
    const s = window.__store!;
    s.set({ terrain: { ...s.get().terrain, enabled3d: false } });
  });
}

/** Asks for a route; `tag` moves the destination a little, so a second call is a new route (same ends: no new route). */
async function setRoute(page: Page, tag: number): Promise<void> {
  await page.evaluate(
    ([a, b0, tag]) => {
      const s = window.__store!;
      (window as unknown as { __oldRoutes: unknown }).__oldRoutes = s.get().routes;
      const b: [number, number] = [b0[0] + tag * 0.001, b0[1]];
      const start = { id: `a-${tag}`, lngLat: a, label: 'Newark, New Jersey' };
      const end = { id: `b-${tag}`, lngLat: b, label: 'Milwaukee, Wisconsin' };
      s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
    },
    [A, B, tag] as const,
  );
  // the router has answered: a new set of routes (the mocked router draws the same line every time)
  await page.waitForFunction(() => {
    const r = window.__store!.get().routes;
    return r.length > 0 && r !== (window as unknown as { __oldRoutes: unknown }).__oldRoutes;
  });
  await waitForProfile(page);
}

/** Where the route's ends are on the map, the part of the map you can see (inside its padding), and the zoom. */
const routeOnScreen = (page: Page) =>
  page.evaluate(() => {
    const m = window.__map!;
    const c = window.__store!.get().routes[0]!.coordinates;
    const ends = [m.project(c[0]!), m.project(c[c.length - 1]!)];
    const p = m.getPadding();
    const canvas = m.getCanvas();
    const visible = { top: p.top ?? 0, bottom: canvas.clientHeight - (p.bottom ?? 0), left: 0, right: canvas.clientWidth };
    const inside = ends.every((e) => e.x >= visible.left && e.x <= visible.right && e.y >= visible.top && e.y <= visible.bottom);
    // the ends span most of the visible width or height: framed, not a dot on a continent
    const span = Math.max(Math.abs(ends[0]!.x - ends[1]!.x) / canvas.clientWidth, Math.abs(ends[0]!.y - ends[1]!.y) / (visible.bottom - visible.top));
    return { inside, span, moving: m.isMoving(), sheetOpen: (p.bottom ?? 0) > 100 };
  });

test('a new route is zoomed to, between the stops card and the sheet', async ({ page }) => {
  await open(page);
  await setRoute(page, 1);
  await expect.poll(() => routeOnScreen(page), { timeout: 15_000 }).toMatchObject({ inside: true, moving: false, sheetOpen: true });
  expect((await routeOnScreen(page)).span).toBeGreaterThan(0.6);

  // the camera somewhere else (another city), then a new route: the map goes to the new route
  await page.evaluate(() => window.__map!.jumpTo({ center: [-104.99, 39.74], zoom: 12 }));
  await setRoute(page, 2);
  await expect.poll(() => routeOnScreen(page), { timeout: 15_000 }).toMatchObject({ inside: true, moving: false });
  expect((await routeOnScreen(page)).span).toBeGreaterThan(0.6);
});

test('a route the user has moved away from stays where the user put it when the sheet changes', async ({ page }) => {
  await open(page);
  await setRoute(page, 1);
  await expect.poll(() => routeOnScreen(page), { timeout: 15_000 }).toMatchObject({ inside: true, moving: false });
  // the user zooms in (a map button is a gesture too), then the sheet changes height: the camera is the user's now
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => page.evaluate(() => window.__map!.isMoving())).toBe(false);
  const camera = () => page.evaluate(() => ({ centre: window.__map!.getCenter().toArray(), zoom: window.__map!.getZoom() }));
  const before = await camera();
  const sheet = () => page.evaluate(() => window.__map!.getPadding().bottom);
  const sheetBefore = await sheet();
  // a tap on the sheet's handle opens it to its next height
  await page.locator('.sheet-handle').click();
  await expect.poll(sheet).not.toBe(sheetBefore); // the padding did change: the check below means something
  await page.waitForTimeout(1500);
  const after = await camera();
  expect(after.zoom).toBeCloseTo(before.zoom, 6);
  expect(after.centre[0]).toBeCloseTo(before.centre[0]!, 6);
  expect(after.centre[1]).toBeCloseTo(before.centre[1]!, 6);
});

test('while driving, the truck is in the part of the map you can see, above the sheet', async ({ page }) => {
  test.slow();
  await open(page);
  await setRoute(page, 1);
  // a GPS fix that stays put, a third of the way along the route: the follow camera comes to rest on it
  await startDriving(page, [A[0] + (B[0] - A[0]) * 0.3, A[1] + (B[1] - A[1]) * 0.3]);
  // driving is not a view: the Route view stays, the map with the drive bar and the Route card in the sheet
  await showMode(page, 'route');
  const bar = page.locator('.drive-bar');
  await expect(bar).toBeVisible();
  const where = () =>
    page.evaluate(() => {
      const m = window.__map!;
      const s = window.__store!.get();
      const at = s.progress && !s.progress.offRoute ? s.progress.snapped : s.position!.lngLat;
      const pt = m.project(at);
      const canvasTop = m.getCanvas().getBoundingClientRect().top;
      const sheetTop = document.querySelector('button.sheet-handle[aria-label^="Expand or collapse the elevation"]')!.parentElement!.getBoundingClientRect().top;
      const p = m.getPadding();
      // the truck's height on the page, where the visible map begins, where the sheet begins; and is the camera still
      return { y: Math.round(canvasTop + pt.y), top: Math.round(canvasTop + (p.top ?? 0)), sheetTop: Math.round(sheetTop), moving: m.isMoving() };
    });
  // the camera has come to rest: two readings a second apart agree
  let w = await where();
  await expect(async () => {
    await page.waitForTimeout(1000);
    const next = await where();
    const settled = !next.moving && next.y === w.y && next.sheetTop === w.sheetTop;
    w = next;
    expect(settled).toBe(true);
  }).toPass({ timeout: 30_000 });
  // under the stops card and above the sheet (it was 30–40 px under the sheet's edge), in the lower half of what you
  // can see, so there is road ahead above the truck
  expect(w.y).toBeGreaterThan(w.top);
  expect(w.y).toBeLessThan(w.sheetTop - 20);
  expect(w.y).toBeGreaterThan((w.top + w.sheetTop) / 2);
  // the drive bar is the first thing in the sheet, in view above the page bar, with Stop in reach (a 44 px target)
  const vp = page.viewportSize()!;
  const bb = (await bar.boundingBox())!;
  const nav = (await page.locator('.nav-shell').boundingBox())!;
  expect(bb.y).toBeGreaterThan(w.sheetTop);
  expect(bb.x).toBeGreaterThanOrEqual(0);
  expect(bb.x + bb.width).toBeLessThanOrEqual(vp.width);
  expect(bb.y + bb.height).toBeLessThanOrEqual(nav.y + 0.5);
  const card = (await page.locator('.route-card').boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(bb.y + bb.height); // the Route card comes after it
  await expect(bar.locator('.db-cell')).toHaveCount(4);
  await expect(bar.locator('.db-cell[data-key="left"] .db-num')).toContainText(/\d/);
  const stop = bar.getByRole('button', { name: 'Stop', exact: true });
  const sb = (await stop.boundingBox())!;
  expect(sb.width).toBeGreaterThanOrEqual(44);
  expect(sb.height).toBeGreaterThanOrEqual(44);
  await stop.click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().liveMode)).toBe('off');
  await expect(bar).toBeHidden();
});
