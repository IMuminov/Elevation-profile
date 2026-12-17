// iPad acceptance checks (browser emulation of a 13-inch iPad Pro; not a physical device).
// Network is fully mocked: Youngstown, OH → Jersey City, NJ fixtures, flat terrain tiles, minimal basemap.
import { expect, test, type Page } from '@playwright/test';
import { fixture, showMode, waitForProfile } from './helpers';

const LANDSCAPE = { width: 1376, height: 1032 };
const PORTRAIT = { width: 1032, height: 1376 };
const SPLIT = { width: 678, height: 1032 };
const cors = { 'access-control-allow-origin': '*' };

test.use({ viewport: LANDSCAPE, hasTouch: true });
test.skip(({ isMobile }) => isMobile, 'iPad checks run once, in the desktop project with an iPad viewport');

interface Mocks {
  /** standard truck-route requests (the toll-avoiding candidate is counted separately) */
  routing: number;
  avoid: number;
  /** the basemap style has been delivered */
  styleServed: boolean;
  /** with a delayed style: deliver it once the minimum delay has also passed */
  releaseStyle(): void;
}
/**
 * With `styleDelayMs`, the basemap style is held for at least that long AND until the test calls
 * `releaseStyle()`, so "the user acted during the delay" never depends on how fast the machine types.
 */
async function mockAll(page: Page, styleDelayMs = 0): Promise<Mocks> {
  let release: () => void = () => {};
  const released = new Promise<void>((res) => (release = res));
  const m: Mocks = { routing: 0, avoid: 0, styleServed: false, releaseStyle: () => release() };
  await page.route('**/tiles.openfreemap.org/styles/**', async (r) => {
    if (styleDelayMs) await Promise.all([new Promise((res) => setTimeout(res, styleDelayMs)), released]);
    m.styleServed = true;
    await r.fulfill({
      json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: {} }] },
      headers: cors,
    });
  });
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) =>
    r.fulfill({ path: 'tests/fixtures/tiles/terrarium-ramp.png', contentType: 'image/png', headers: cors }),
  );
  await page.route('**/photon.komoot.io/api/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    return r.fulfill({
      body: fixture(/jersey/i.test(q) ? 'photon-jerseycity.json' : 'photon-youngstown.json'),
      contentType: 'application/json',
      headers: cors,
    });
  });
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => {
    const j = JSON.parse(new URL(r.request().url()).searchParams.get('json') ?? '{}') as {
      alternates?: number;
      costing_options?: { truck?: { exclude_tolls?: boolean } };
    };
    if (j.costing_options?.truck?.exclude_tolls) m.avoid++;
    else m.routing++;
    const f = j.costing_options?.truck?.exclude_tolls ? 'valhalla-yng-jc-notoll.json' : 'valhalla-yng-jc.json';
    const body = JSON.parse(fixture(f)) as { alternates?: unknown[] };
    if (!j.alternates) delete body.alternates; // like the server: no alternates unless asked
    return r.fulfill({ json: body, headers: cors });
  });
  await page.route('**/gis1.dot.illinois.gov/**', (r) => r.fulfill({ status: 204, headers: cors }));
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1'));
  return m;
}

async function pick(page: Page, nth: number, text: string): Promise<void> {
  const input = page.locator('.route-panel input[role=combobox]').nth(nth);
  await input.click();
  await input.fill(text);
  const opt = page.locator('.sb-list [role=option]', { hasText: text }).first();
  await opt.click();
  await expect(page.locator('.sb-list:not([hidden])')).toHaveCount(0);
}

async function setRoute(page: Page): Promise<void> {
  await page.waitForFunction(() => !!window.__store);
  await page.evaluate(() => {
    const s = window.__store!;
    const start = { id: 'a', lngLat: [-80.6520161, 41.1035786] as [number, number], label: 'Youngstown, Ohio' };
    const end = { id: 'b', lngLat: [-74.047455, 40.7215682] as [number, number], label: 'Jersey City, New Jersey' };
    s.set({ slots: { start, via: [], end }, waypoints: [start, end] });
  });
  await waitForProfile(page);
}

async function startSim(page: Page): Promise<void> {
  await showMode(page, 'live');
  await page.getByRole('button', { name: 'Simulate' }).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().liveMode)).toBe('sim');
  await page.evaluate(() => window.__live!.seek(window.__store!.get().profile!.stats.totalDistance * 0.4));
  await expect.poll(() => page.evaluate(() => window.__store!.get().progress?.distanceAlong ?? 0)).toBeGreaterThan(1000);
}

const stat = (page: Page, key: string) => page.locator(`.stat[data-key="${key}"] .stat-num`);
const along = (page: Page) => page.evaluate(() => window.__store!.get().progress?.distanceAlong ?? 0);

test('planner works while the basemap style is delayed 8 s: one routing request, inputs kept, no extra tap', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const m = await mockAll(page, 8000);
  await page.goto('/?map&debug');
  await pick(page, 0, 'Youngstown');
  await pick(page, 1, 'Jersey City'); // the route is asked for as soon as both ends are set: no Route button
  // everything above happened while the basemap style was still held back
  expect(m.styleServed).toBe(false);
  // release it now: the app gives up on a style that takes longer than STYLE_TIMEOUT_MS (20 s) and offers a retry
  m.releaseStyle();
  await waitForProfile(page, 60_000);
  await page.waitForFunction(() => window.__map?.isStyleLoaded() && window.__map.getStyle().layers.some((l) => l.id === 'background'), null, {
    timeout: 30_000,
  });
  await expect
    .poll(() => page.evaluate(() => window.__map!.querySourceFeatures('route').length), { timeout: 15_000 })
    .toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  expect(m.routing).toBe(1);
  expect(m.avoid).toBeLessThanOrEqual(1); // the toll-avoiding candidate, at most once
  const values = await page.locator('.route-panel input[role=combobox]').evaluateAll((els) =>
    els.map((e) => (e as HTMLInputElement).value),
  );
  expect(values[0]).toMatch(/Youngstown/);
  expect(values[1]).toMatch(/Jersey City/);
});

test('basemap failure offers a retry; route and elevation stay usable', async ({ page }) => {
  await mockAll(page);
  let fail = true;
  await page.route('**/tiles.openfreemap.org/styles/**', (r) =>
    fail
      ? r.fulfill({ status: 503, body: 'down' })
      : r.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] }, headers: cors }),
  );
  await page.goto('/?map&debug');
  await expect(page.getByRole('button', { name: 'Retry map' })).toBeVisible({ timeout: 30_000 });
  await setRoute(page);
  fail = false;
  await page.getByRole('button', { name: 'Retry map' }).click();
  await expect(page.locator('.map-status')).toBeHidden({ timeout: 15_000 });
  await expect
    .poll(() => page.evaluate(() => window.__map!.querySourceFeatures('route').length), { timeout: 15_000 })
    .toBeGreaterThan(0);
});

test('live start shows the Live panel and shrinks the planner to its summary; one tap reopens it with entries intact', async ({
  page,
}) => {
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await startSim(page);
  const side = page.locator('.side-panel');
  const panel = page.locator('.route-panel');
  await expect(panel).toHaveClass(/collapsed/);
  await expect(panel.locator('.rp-title')).toContainText('Youngstown');
  await expect(side).toBeVisible();
  // the drive controls stay reachable while the planner is a summary
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await panel.locator('.rp-title').click();
  await expect(panel).not.toHaveClass(/collapsed/);
  await expect(page.locator('.route-panel input[role=combobox]').first()).toHaveValue(/Youngstown/);
  // GPS updates keep an explicitly reopened planner open
  const d0 = await along(page);
  await expect.poll(() => along(page), { timeout: 10_000 }).toBeGreaterThan(d0);
  await expect(panel).not.toHaveClass(/collapsed/);
});

test('stats strip: fixed order, signed grades, ≥44 px targets', async ({ page }) => {
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  const labels = await page.locator('.stat-label').allTextContents();
  expect(labels).toEqual([
    'Miles left',
    'Elevation',
    'Grade',
    'Grade +3 s',
    'Next steep',
  ]);
  await startSim(page);
  await expect(stat(page, 'grade3')).toHaveText(/^[+\u2212\u2007]\d+\.\d%$/, { timeout: 10_000 });
  await expect(stat(page, 'grade')).toHaveText(/^[+\u2212\u2007]\d+\.\d%$/);
  // the strip does not shift sideways as values change
  const x0 = await page.locator('.stat[data-key="grade3"]').boundingBox();
  await page.waitForTimeout(2500);
  const x1 = await page.locator('.stat[data-key="grade3"]').boundingBox();
  expect(Math.abs(x0!.x - x1!.x)).toBeLessThan(1);
  expect(Math.abs(x0!.width - x1!.width)).toBeLessThan(1);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#ui-root button, #ui-root summary, .route-pill')]
      .filter((b) => b.offsetParent && b.getBoundingClientRect().width > 0)
      .filter((b) => !b.closest('.maplibregl-ctrl-attrib, .trip-details, .sb-list'))
      .map((b) => ({ t: b.textContent?.trim() || b.getAttribute('aria-label'), r: b.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 44 - 0.5)
      .map(({ t, r }) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  expect(small).toEqual([]);
});

test('expand elevation while driving: stats keep updating, camera and chart window restored', async ({ page }) => {
  test.setTimeout(120_000);
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await startSim(page);
  const spanButton = page.locator('.pp-span');
  for (let i = 0; i < 8 && await spanButton.textContent() !== '10 mi'; i++) await spanButton.click();
  await expect(spanButton).toHaveText('10 mi');
  const camera = () =>
    page.evaluate(() => {
      const m = window.__map!;
      return { w: m.getCanvas().clientWidth, h: m.getCanvas().clientHeight };
    });
  const cam0 = await camera();
  const span = () => page.evaluate(() => window.__chart!.u!.scales.x!.max! - window.__chart!.u!.scales.x!.min!);
  const expand = page.getByRole('button', { name: 'Expand elevation' });
  await expand.click(); // = the Elevation view
  await expect(page.locator('.map-menu [data-mode="elevation"]')).toHaveAttribute('aria-pressed', 'true');
  const restore = page.getByRole('button', { name: 'Show map' });
  await expect(restore).toBeVisible();
  await expect(restore).toHaveAttribute('aria-pressed', 'true');
  const chart = (await page.locator('.pp-chart').boundingBox())!;
  expect(chart.height).toBeGreaterThan(LANDSCAPE.height * 0.45);
  await expect(page.locator('.stats-strip')).toBeVisible();
  // the drive keeps going while expanded and the strip keeps updating. "Miles left" alone is too coarse to wait on
  // (whole miles at this distance: over a minute per step at 1× speed), so any change of the strip's figures counts.
  const d0 = await along(page);
  const strip0 = await page.locator('.stats-strip').textContent();
  await expect.poll(() => along(page), { timeout: 20_000 }).toBeGreaterThan(d0);
  await expect.poll(() => page.locator('.stats-strip').textContent(), { timeout: 45_000 }).not.toBe(strip0);
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('sim');
  // after the "Show 10 mi" pick, live follow resumes with its own window (look-ahead + 10 % behind);
  // wait for that before sampling, then Restore must not reset or rescale it
  const followSpan = await page.evaluate(() => (window.__store!.get().lookaheadMeters * 1.1) / 1609.344);
  await expect.poll(span, { timeout: 20_000 }).toBeCloseTo(followSpan, 1);
  const span0 = await span();
  await restore.click();
  await expect(expand).toBeVisible();
  expect(await camera()).toEqual(cam0); // map box never changed
  expect(Math.abs((await span()) - span0)).toBeLessThan(0.5);
  expect(await span()).toBeLessThan(15); // still the zoomed window, not the full route
  expect(await page.evaluate(() => window.__store!.get().followMode)).toBe(true);
});

test('rotate, narrow, toggle sidebar and theme during a drive: route, progress and stats survive', async ({ page }) => {
  test.setTimeout(90_000);
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await startSim(page);
  for (const [vp, theme] of [
    [PORTRAIT, 'dark'],
    [SPLIT, 'light'],
    [LANDSCAPE, 'dark'],
  ] as const) {
    const d0 = await along(page);
    await page.setViewportSize(vp);
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
      window.dispatchEvent(new Event('ep:theme'));
    }, theme);
    await expect.poll(() => along(page), { timeout: 20_000 }).toBeGreaterThan(d0);
    await expect(page.locator('.stats-strip')).toBeVisible();
    await expect(stat(page, 'left')).toHaveText(/^\d+$/);
    const strip = (await page.locator('.stats-strip').boundingBox())!;
    expect(strip.y + strip.height).toBeLessThanOrEqual(vp.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // the route survives the theme/size change in the map's data at once…
    expect(
      await page.evaluate(async () => {
        const src = window.__map!.getSource('route') as unknown as { getData(): Promise<{ geometry?: { coordinates?: unknown[] } }> };
        return (await src.getData()).geometry?.coordinates?.length ?? 0;
      }),
    ).toBeGreaterThan(1);
    // …and is drawn again once software rendering catches up
    await expect
      .poll(() => page.evaluate(() => window.__map!.querySourceFeatures('route').length), { timeout: 30_000 })
      .toBeGreaterThan(0);
    await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  }
  // Split View: with no side rail any more the strip has the whole width: its cells stay on screen, in one row
  await page.setViewportSize(SPLIT);
  const g = (await page.locator('.stat[data-key="grade"]').boundingBox())!;
  const l = (await page.locator('.stat[data-key="left"]').boundingBox())!;
  expect(g.x + g.width).toBeLessThanOrEqual(SPLIT.width + 1);
  expect(Math.abs(g.y - l.y)).toBeLessThan(2);
  // sidebar toggle during the drive
  await page.setViewportSize(LANDSCAPE);
  const pill = page.locator('.route-pill');
  if (await pill.isVisible()) await pill.click();
  await expect(page.locator('.side-panel')).toBeVisible();
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('sim');
});

test('3D terrain on and off changes only terrain rendering', async ({ page }) => {
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  const snapshot = () =>
    page.evaluate(() => {
      const s = window.__store!.get();
      return JSON.stringify({ stats: s.profile!.stats, pts: s.profile!.points.slice(0, 200), routes: s.routes.map((r) => r.distance) });
    });
  const a = await snapshot();
  await page.evaluate(() => window.__store!.set({ terrain: { ...window.__store!.get().terrain, enabled3d: true } }));
  const b = await snapshot();
  await page.evaluate(() => window.__store!.set({ terrain: { ...window.__store!.get().terrain, enabled3d: false } }));
  await page.waitForTimeout(500);
  const c = await snapshot();
  expect(b).toBe(a);
  expect(c).toBe(a);
  expect(await page.evaluate(() => window.__store!.get().profileStatus)).toBe('ready');
});

async function openTolls(page: Page): Promise<void> {
  await page.locator('.toll-row').click();
  // a fixed departure inside the verified tariff period (rates depend on the date and time of entry)
  await page.getByLabel('Departure').fill('2026-12-09T10:00');
  await page.getByLabel('Departure').dispatchEvent('change');
}

test('toll comparison: Youngstown OH → Jersey City NJ, official tariffs, per-charge details', async ({ page }) => {
  test.setTimeout(90_000);
  const m = await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  const routes = page.locator('.rp-route');
  await expect(routes).toHaveCount(3, { timeout: 15_000 });
  await showMode(page, 'tolls');
  const row = page.locator('.toll-row');
  // the first route reaches Jersey City by the Holland Tunnel approach, which is only charged New York-bound
  await expect(row).toContainText('Estimated tolls: No tolls', { timeout: 15_000 });
  // the toll-avoiding request was sent once and found the same road: not listed twice
  await expect.poll(() => m.avoid).toBe(1);
  expect(m.routing).toBe(1);
  await openTolls(page);
  await expect(page.locator('.toll-body')).toContainText('returned a route already listed');
  const cands = page.locator('.toll-cand');
  await expect(cands).toHaveCount(3);
  await expect(cands.nth(1)).toContainText(/Est\. tolls\$29(?!\d)/);
  await expect(cands.nth(1)).toContainText('Pennsylvania Turnpike, New Jersey Turnpike');
  // the selected route is fully priced (no tolls); route 2 is longer and pays $29 (its flagged I-78 stretch before
  // Turnpike 14 is the entry plaza's maneuver: "No charge", QA 2026-12-15)
  await expect(cands.nth(1)).toContainText(/costs \$\d+ more/);
  // every route is fully priced: the cheapest is named
  await expect(page.locator('.toll-best')).toHaveText('Lowest estimated cost among the routes compared');
  // per-charge details of route 2
  await cands.nth(1).locator('.toll-cand-head').click();
  await expect(page.locator('.toll-charge')).toHaveCount(3);
  const pa = page.locator('.toll-charge.toll-ticket', { hasText: 'Pennsylvania Turnpike' });
  await expect(pa).toContainText(/\$15(?!\d)/);
  await expect(pa).toContainText('(95) →');
  await expect(pa).toContainText('southbound');
  await expect(pa).toContainText('E-ZPass');
  await expect(page.locator('.toll-charge.toll-ticket', { hasText: 'New Jersey Turnpike' })).toContainText(/\$14(?!\d)/);
  await expect(page.locator('.toll-charge.toll-no-charge')).toContainText('where the route gets on the New Jersey Turnpike');
  // the map highlights the charged stretches of the selected route
  await expect.poll(() => page.evaluate(() => window.__map!.querySourceFeatures('toll-runs').length)).toBeGreaterThan(0);
  // inputs re-price: 6 axles
  await page.getByLabel('Axles').selectOption('6');
  await expect(pa).not.toContainText(/\$15(?!\d)/);
  for (const el of await page.locator('.toll-body :is(button, select, input)').all()) {
    expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test('toll comparison: a toll-avoiding candidate is added after the first route and ranked honestly', async ({ page }) => {
  test.setTimeout(90_000);
  await mockAll(page);
  // the standard request finds only the PA/NJ Turnpike route
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => {
    const j = JSON.parse(new URL(r.request().url()).searchParams.get('json') ?? '{}') as {
      costing_options?: { truck?: { exclude_tolls?: boolean } };
    };
    const avoid = j.costing_options?.truck?.exclude_tolls;
    const d = JSON.parse(fixture(avoid ? 'valhalla-yng-jc-notoll.json' : 'valhalla-yng-jc.json')) as {
      trip: unknown;
      alternates: Array<{ trip: unknown }>;
    };
    return r.fulfill({ json: { trip: avoid ? d.alternates[1]!.trip : d.alternates[0]!.trip }, headers: cors });
  });
  await page.goto('/?map&debug');
  await setRoute(page);
  const routes = page.locator('.rp-route');
  await expect(routes).toHaveCount(2, { timeout: 15_000 });
  await showMode(page, 'tolls');
  await expect(page.locator('.toll-row-sum')).toHaveText('Estimated tolls: $29', { timeout: 15_000 });
  await openTolls(page);
  const cands = page.locator('.toll-cand');
  await expect(cands.nth(1)).toContainText('Avoids tolls');
  await expect(cands.nth(1)).toContainText('No tolls');
  await expect(cands.nth(0)).toHaveAttribute('aria-current', 'true');
  // both are fully priced: the free route saves the tolls less its extra fuel
  await expect(cands.nth(1)).toContainText(/saves \$\d+/);
  // selecting the candidate keeps the comparison and swaps the selected route
  await cands.nth(1).locator('.toll-cand-head').click();
  await expect(cands.nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.toll-row')).toContainText('Estimated tolls: No tolls');
  await expect(cands.nth(0)).toContainText(/costs \$\d+ more/);
});

test('toll comparison: a toll-free trip is verified against the tariffs and sends no extra request', async ({ page }) => {
  test.setTimeout(90_000);
  const m = await mockAll(page);
  let avoid = 0;
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => {
    if (r.request().url().includes('exclude_tolls')) avoid++;
    return r.fulfill({ body: fixture('valhalla-yng-jc-notoll.json'), contentType: 'application/json', headers: cors });
  });
  await page.goto('/?map&debug');
  await setRoute(page);
  await expect(page.locator('.rp-route')).toHaveCount(3, { timeout: 15_000 });
  await showMode(page, 'tolls');
  await expect(page.locator('.toll-row')).toContainText('Estimated tolls: No tolls', { timeout: 15_000 });
  await openTolls(page);
  await expect(page.locator('.toll-kind-free')).toHaveCount(3);
  await expect(page.locator('.toll-body')).toContainText('No tolled stretch on this route.');
  // all three are fully priced: the cheapest is named, with the honest wording
  await expect(page.locator('.toll-best')).toHaveText('Lowest estimated cost among the routes compared');
  expect(avoid + m.avoid).toBe(0);
});

test('Split View: the floating sidebar leaves the chart and its drive controls reachable', async ({ page }) => {
  await page.setViewportSize(SPLIT);
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await expect(page.locator('#app')).toHaveClass(/side-overlay/); // the Route view: map and chart side by side
  await expect(page.locator('.side-panel')).toBeVisible();
  const side = (await page.locator('.side-panel').boundingBox())!;
  const chart = (await page.locator('.profile-panel').boundingBox())!;
  expect(side.x + side.width).toBeLessThanOrEqual(chart.x);
  await showMode(page, 'live');
  await page.getByRole('button', { name: 'Simulate' }).first().click({ trial: true });
});

test('expanded elevation: swipe left/right on the chart pans the range; hold-and-drag still scrubs', async ({ page }) => {
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  const win = () => page.evaluate(() => window.__chart!.getWindow());
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (fromX: number, toX: number, y: number, holdMs = 0, check?: () => Promise<void>) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y }] });
    if (holdMs) await page.waitForTimeout(holdMs);
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: fromX + ((toX - fromX) * i) / steps, y }],
      });
      await page.waitForTimeout(holdMs ? 30 : 60); // slow, so no fling
    }
    await page.waitForTimeout(80);
    await check?.();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(200);
  };

  const spanButton = page.locator('.pp-span');
  for (let i = 0; i < 8 && await spanButton.textContent() !== '30 mi'; i++) await spanButton.click();
  await expect(spanButton).toHaveText('30 mi');
  const expandBtn = page.getByRole('button', { name: 'Expand elevation' });
  if (await expandBtn.isVisible()) await expandBtn.click();
  await expect(page.getByRole('button', { name: 'Show map' })).toBeVisible();
  // let the expanded chart finish resizing before measuring it
  const overBox = () => page.locator('.pp-chart .u-over').boundingBox();
  let box = (await overBox())!;
  await expect
    .poll(async () => {
      const prev = box;
      await page.waitForTimeout(250);
      box = (await overBox())!;
      return Math.abs(box.width - prev.width) + Math.abs(box.height - prev.height);
    })
    .toBe(0);
  const y = box.y + box.height / 2;
  const [s0, e0] = await win();

  // swipe left → further along the route, same width; the profile moved with the finger
  await swipe(box.x + box.width * 0.7, box.x + box.width * 0.3, y);
  const [s1, e1] = await win();
  expect(s1).toBeGreaterThan(s0 + (e0 - s0) * 0.3);
  expect(e1 - s1).toBeCloseTo(e0 - s0, 0);

  // swipe right → back toward the start
  await swipe(box.x + box.width * 0.3, box.x + box.width * 0.6, y);
  const [s2] = await win();
  expect(s2).toBeLessThan(s1 - (e0 - s0) * 0.2);

  // press-and-hold, then drag: scrubs the cursor, range unchanged
  const hover = () => page.evaluate(() => window.__store!.get().hoverDistance);
  await swipe(box.x + box.width * 0.2, box.x + box.width * 0.8, y, 500, async () => {
    // the cursor sits under the finger, near the right end of the visible range
    const [ws, we] = await win();
    expect(await hover()).toBeGreaterThan(ws + (we - ws) * 0.7);
  });
  const [s3] = await win();
  expect(Math.abs(s3 - s2)).toBeLessThan(1);

  // restored: a swipe scrubs as before and does not pan
  await page.getByRole('button', { name: 'Show map' }).click();
  const small = (await page.locator('.pp-chart .u-over').boundingBox())!;
  await swipe(small.x + small.width * 0.7, small.x + small.width * 0.3, small.y + small.height / 2);
  const [s4] = await win();
  expect(Math.abs(s4 - s3)).toBeLessThan(1);
});

test('"Back to current elevation" appears after moving the chart away while driving and brings it back', async ({
  page,
}) => {
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  const back = page.getByRole('button', { name: 'Back to current elevation' });
  await expect(back).toBeHidden(); // not driving: there is no current position
  await startSim(page);
  const expandBtn = page.getByRole('button', { name: 'Expand elevation' });
  if (await expandBtn.isVisible()) await expandBtn.click();
  await expect(back).toBeHidden(); // following the truck
  // move the chart to the start of the route, away from the truck (as a swipe or the overview would)
  await page.evaluate(() => window.__chart!.setWindow(0, 5000));
  await expect(back).toBeVisible();
  const box = (await back.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(back).toBeHidden();
  const [ws, we] = await page.evaluate(() => window.__chart!.getWindow());
  const d = await along(page);
  expect(d).toBeGreaterThanOrEqual(ws);
  expect(d).toBeLessThanOrEqual(we);
  // it stays on the truck: follow resumed at once, not after the 10 s pause
  await page.waitForTimeout(1500);
  await expect(back).toBeHidden();
});

test('stats strip: five equal cells with one number size; its side button hides it and the chart takes the room', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  const strip = page.locator('.stats-strip');
  await expect(strip).toBeVisible();
  const cells = await page.locator('.stat').evaluateAll((els) => els.map((e) => ({
    w: Math.round(e.getBoundingClientRect().width), f: getComputedStyle(e.querySelector('.stat-num')!).fontSize,
  })));
  expect(cells).toHaveLength(5);
  expect(Math.max(...cells.map((c) => c.w)) - Math.min(...cells.map((c) => c.w))).toBeLessThanOrEqual(1);
  expect(new Set(cells.map((c) => c.f)).size).toBe(1);
  const toggle = strip.getByRole('button', { name: 'Hide driving statistics' });
  const chartBefore = (await page.locator('.pp-chart').boundingBox())!.height;
  expect((await toggle.boundingBox())!.width).toBeLessThan(48); // small, at the side
  await toggle.click();
  await expect(page.locator('.stat').first()).toBeHidden();
  await expect.poll(async () => (await page.locator('.pp-chart').boundingBox())!.height).toBeGreaterThan(chartBefore + 40);
  // remembered for the next visit; the corner button brings it back
  expect(await page.evaluate(() => localStorage.getItem('ep:strip-hidden:v1'))).toBe('1');
  await page.getByRole('button', { name: 'Show driving statistics' }).click();
  await expect(page.locator('.stat').first()).toBeVisible();
});
