// iPad acceptance checks (browser emulation of a 13-inch iPad Pro; not a physical device).
// Network is fully mocked: Youngstown, OH → Jersey City, NJ fixtures, flat terrain tiles, minimal basemap.
import { expect, test, type Page } from '@playwright/test';
import { fixture, startDriving, waitForProfile } from './helpers';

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

/** A point of the route, [lng, lat], at fraction `f` of its length: where the made-up GPS puts the truck. */
const routePoint = (page: Page, f: number): Promise<[number, number]> =>
  page.evaluate((frac) => {
    const pts = window.__store!.get().profile!.points;
    const p = pts[Math.round((pts.length - 1) * frac)]!;
    return [p.lng, p.lat] as [number, number];
  }, f);

/** Start driving with the truck 40 % along the route (there is no simulator: the browser's GPS position is set). */
async function startDrive(page: Page, f = 0.4): Promise<void> {
  await startDriving(page, await routePoint(page, f));
  await expect.poll(() => along(page)).toBeGreaterThan(1000);
  await expect(page.locator('.drive-bar')).toBeVisible();
}

/** The next GPS fix: the truck is now at fraction `f` of the route. */
async function moveTo(page: Page, f: number): Promise<void> {
  const [longitude, latitude] = await routePoint(page, f);
  await page.context().setGeolocation({ longitude, latitude, accuracy: 10 });
}

const cell = (page: Page, key: 'left' | 'elev' | 'grade' | 'next') => page.locator(`.db-cell[data-key="${key}"]`);
const num = (page: Page, key: 'left' | 'elev' | 'grade' | 'next') => cell(page, key).locator('.db-num');
const along = (page: Page) => page.evaluate(() => window.__store!.get().progress?.distanceAlong ?? 0);
/** "▲ +3.2%", "▼ −3.2%", or a level grade with no arrow: the arrow always agrees with the sign. */
const SIGNED_GRADE = /^(?:▲ \+|▼ \u2212|[+\u2212\u2007])\d+\.\d%$/;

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

test('driving start shows the drive bar and shrinks the planner to its summary; one tap reopens it with entries intact', async ({
  page,
  context,
}) => {
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  // the Route card's own button, with a made-up GPS position 40 % along the route
  const [longitude, latitude] = await routePoint(page, 0.4);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude, latitude, accuracy: 10 });
  await page.locator('.route-card').getByRole('button', { name: 'Start driving' }).click();
  await expect.poll(() => page.evaluate(() => window.__store!.get().liveMode)).toBe('gps');
  await expect.poll(() => along(page)).toBeGreaterThan(1000);
  await expect(page.locator('.drive-bar')).toBeVisible();
  await expect(page.locator('.route-card').getByRole('button', { name: 'Stop driving' })).toBeVisible();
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
  await moveTo(page, 0.42);
  await expect.poll(() => along(page), { timeout: 10_000 }).toBeGreaterThan(d0);
  await expect(panel).not.toHaveClass(/collapsed/);
});

test('drive bar: fixed order, signed grades, ≥44 px targets', async ({ page }) => {
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  // planning shows no empty readings: the bar is there only while driving
  await expect(page.locator('.drive-bar')).toBeHidden();
  await startDrive(page);
  expect(await page.locator('.db-cell').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key))).toEqual(['left', 'elev', 'grade', 'next']);
  expect(await page.locator('.db-label').allTextContents()).toEqual(['To go', 'Elevation', 'Grade', 'Next steep grade']);
  await expect(num(page, 'grade')).toHaveText(SIGNED_GRADE, { timeout: 10_000 });
  await expect(num(page, 'left')).toHaveText(/^\d+$/);
  await expect(cell(page, 'left').locator('.db-sub')).toHaveText('mi left');
  await expect(num(page, 'elev')).toHaveText(/^[\d,]+ ft$/);
  // nothing in the bar shifts as the values change: every figure keeps its place
  const boxes = async () => ({
    bar: (await page.locator('.drive-bar').boundingBox())!,
    left: (await cell(page, 'left').boundingBox())!,
    elev: (await cell(page, 'elev').boundingBox())!,
    grade: (await cell(page, 'grade').boundingBox())!,
    next: (await cell(page, 'next').boundingBox())!,
    stop: (await page.locator('.db-stop').boundingBox())!,
  });
  const b0 = await boxes();
  const text0 = await page.locator('.db-cells').textContent();
  await moveTo(page, 0.55);
  await expect.poll(() => page.locator('.db-cells').textContent(), { timeout: 10_000 }).not.toBe(text0);
  await expect(num(page, 'grade')).toHaveText(SIGNED_GRADE);
  const b1 = await boxes();
  for (const k of ['bar', 'left', 'elev', 'grade', 'next', 'stop'] as const) {
    expect(Math.abs(b0[k].x - b1[k].x)).toBeLessThan(1);
    expect(Math.abs(b0[k].y - b1[k].y)).toBeLessThan(1);
    expect(Math.abs(b0[k].height - b1[k].height)).toBeLessThan(1);
  }
  expect(Math.abs(b0.bar.width - b1.bar.width)).toBeLessThan(1);
  expect(Math.abs(b0.stop.width - b1.stop.width)).toBeLessThan(1);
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

test('expand elevation while driving: the drive bar keeps updating, camera and chart window restored', async ({ page }) => {
  test.setTimeout(120_000);
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await startDrive(page);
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
  const bar = page.locator('.drive-bar');
  await expect(bar).toBeVisible();
  // the drive keeps going while expanded and the bar keeps updating: the next GPS fix is 6 % further along the route
  const d0 = await along(page);
  const left0 = await num(page, 'left').textContent();
  const bar0 = await bar.textContent();
  await moveTo(page, 0.46);
  await expect.poll(() => along(page), { timeout: 20_000 }).toBeGreaterThan(d0);
  await expect.poll(() => bar.textContent(), { timeout: 20_000 }).not.toBe(bar0);
  await expect.poll(async () => Number(await num(page, 'left').textContent()), { timeout: 20_000 }).toBeLessThan(Number(left0));
  await expect(num(page, 'grade')).toHaveText(SIGNED_GRADE);
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('gps');
  // after the "Show 10 mi" pick, live follow resumes with its own window (look-ahead + 10 % behind);
  // wait for that before sampling, then Restore must not reset or rescale it
  const followSpan = await page.evaluate(() => (window.__store!.get().lookaheadMeters * 1.1) / 1609.344);
  await expect.poll(span, { timeout: 20_000 }).toBeCloseTo(followSpan, 1);
  const span0 = await span();
  // the chart followed the truck to its new place
  const [ws, we] = await page.evaluate(() => window.__chart!.getWindow());
  expect(await along(page)).toBeGreaterThanOrEqual(ws);
  expect(await along(page)).toBeLessThanOrEqual(we);
  await restore.click();
  await expect(expand).toBeVisible();
  expect(await camera()).toEqual(cam0); // map box never changed
  expect(Math.abs((await span()) - span0)).toBeLessThan(0.5);
  expect(await span()).toBeLessThan(15); // still the zoomed window, not the full route
  expect(await page.evaluate(() => window.__store!.get().followMode)).toBe(true);
});

test('rotate, narrow, toggle sidebar and theme during a drive: route, progress and the drive bar survive', async ({ page }) => {
  test.setTimeout(90_000);
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await startDrive(page);
  let f = 0.4;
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
    // the GPS keeps coming in the new arrangement
    f += 0.02;
    await moveTo(page, f);
    await expect.poll(() => along(page), { timeout: 20_000 }).toBeGreaterThan(d0);
    const bar = page.locator('.drive-bar');
    await expect(bar).toBeVisible();
    await expect(num(page, 'left')).toHaveText(/^\d+$/);
    await expect(num(page, 'grade')).toHaveText(SIGNED_GRADE);
    await expect(page.locator('.db-stop')).toBeVisible();
    const box = (await bar.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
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
  // Split View: the bar has the whole width: its cells and Stop stay on screen, in one row
  await page.setViewportSize(SPLIT);
  const g = (await cell(page, 'grade').boundingBox())!;
  const l = (await cell(page, 'left').boundingBox())!;
  const n = (await cell(page, 'next').boundingBox())!;
  const stop = (await page.locator('.db-stop').boundingBox())!;
  expect(g.x + g.width).toBeLessThanOrEqual(SPLIT.width + 1);
  expect(Math.abs(g.y - l.y)).toBeLessThan(2);
  expect(Math.abs(n.y - l.y)).toBeLessThan(2);
  expect(n.x + n.width).toBeLessThanOrEqual(stop.x + 1);
  expect(stop.x + stop.width).toBeLessThanOrEqual(SPLIT.width + 1);
  // sidebar toggle during the drive
  await page.setViewportSize(LANDSCAPE);
  const pill = page.locator('.route-pill');
  if (await pill.isVisible()) await pill.click();
  await expect(page.locator('.side-panel')).toBeVisible();
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('gps');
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

/** The dialog of a Route card row ("Tolls on this route", "Truck, payment and fuel", "How this is worked out"). */
async function openRow(page: Page, title: string): Promise<import('@playwright/test').Locator> {
  await page.locator('.rc-rows').getByRole('button', { name: new RegExp(`^${title}`) }).click();
  const dlg = page.getByRole('dialog', { name: title });
  await expect(dlg).toBeVisible();
  return dlg;
}
async function closeSheet(page: Page, dlg: import('@playwright/test').Locator): Promise<void> {
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
/** A fixed departure inside the verified tariff period (rates depend on the date and time of entry). */
async function setDeparture(page: Page): Promise<void> {
  const dlg = await openRow(page, 'Truck, payment and fuel');
  await dlg.getByLabel('Departure').fill('2026-12-09T10:00');
  await dlg.getByLabel('Departure').dispatchEvent('change');
  await closeSheet(page, dlg);
}
/** Compare routes, head to head: the two sides (best first), and a route's cell in one factor's row. */
const sides = (page: Page) => page.locator('.route-card .hh-side');
const side = (page: Page, i: number) => page.locator(`.route-card .hh-side[data-index="${i}"]`);
const hhCell = (page: Page, factor: string, nth: number) => page.locator(`.route-card .hh-row[data-factor="${factor}"] .hh-cell`).nth(nth);
const routeCount = (page: Page) => page.evaluate(() => window.__store!.get().routes.length);
const tollsRow = (page: Page) => page.locator('.rc-rows .rc-row-tolls');
const HOW = 'The best route is picked in this order: bad weather first, then tolls + fuel, then time, then distance, then climb.';

test('toll comparison: Youngstown OH → Jersey City NJ, official tariffs, per-charge details', async ({ page }) => {
  test.setTimeout(90_000);
  const m = await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await expect(sides(page)).toHaveCount(2, { timeout: 15_000 });
  await expect.poll(() => routeCount(page)).toBe(3);
  // the first route reaches Jersey City by the Holland Tunnel approach, which is only charged New York-bound
  await expect(tollsRow(page)).toContainText('No tolls', { timeout: 15_000 });
  // the toll-avoiding request was sent once and found the same road: not listed twice, and nothing is said to be missing
  await expect.poll(() => m.avoid).toBe(1);
  expect(m.routing).toBe(1);
  await setDeparture(page);
  await expect(page.locator('.rc-compare .rc-note')).toBeHidden();
  // the free, shorter route is best and selected; the others are picked with "Compare with"
  await expect(sides(page).first()).toHaveAttribute('data-index', '0');
  await expect(side(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(side(page, 0).locator('.hh-tag')).toHaveText('Best for you');
  await expect(hhCell(page, 'cost', 0).locator('.hh-sub')).toHaveText(/^tolls none · fuel \$\d+$/);
  await expect(page.locator('.route-card .hh-chip')).toHaveCount(2);
  // route 2 is longer and pays $29 (its flagged I-78 stretch before Turnpike 14 is the entry plaza's maneuver:
  // "No charge", QA 2026-12-15): it costs more, by more than the $10 that counts
  await page.locator('.route-card .hh-chip[data-index="1"]').click();
  await expect(side(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(hhCell(page, 'cost', 1).locator('.hh-sub')).toHaveText(/^tolls \$29 · fuel \$\d+$/);
  await expect(hhCell(page, 'cost', 1)).toHaveAttribute('data-tone', 'bad');
  await expect(hhCell(page, 'cost', 1).locator('.hh-diff')).toHaveText(/^\+\$\d+$/);
  await expect(page.locator('.route-card .hh-verdict strong')).toHaveText(/^Take I-80 to save \$\d+ in tolls and fuel\.$/);
  const how = await openRow(page, 'How this is worked out');
  await expect(how).toContainText(HOW);
  await expect(how).toContainText('$10 in tolls + fuel, 30 minutes, 25 mi or 3,000 ft of climb.');
  await closeSheet(page, how);
  // per-charge details of route 2: selecting it puts its tolls in the card…
  await expect(tollsRow(page)).toContainText('2 tolls');
  await expect(tollsRow(page)).toContainText('Pennsylvania Turnpike, New Jersey Turnpike');
  await expect(tollsRow(page)).toContainText(/\$29(?!\d)/);
  // …and one by one in its sheet
  let sheet = await openRow(page, 'Tolls on this route');
  await expect(sheet.locator('.toll-details .toll-charge')).toHaveCount(3);
  const pa = page.locator('.toll-charge.toll-ticket', { hasText: 'Pennsylvania Turnpike' });
  await expect(pa).toContainText(/\$15(?!\d)/);
  await expect(pa).toContainText('(95) →');
  await expect(pa).toContainText('southbound');
  await expect(pa).toContainText('E-ZPass');
  await expect(page.locator('.toll-charge.toll-ticket', { hasText: 'New Jersey Turnpike' })).toContainText(/\$14(?!\d)/);
  await expect(page.locator('.toll-charge.toll-no-charge')).toContainText('where the route gets on the New Jersey Turnpike');
  await closeSheet(page, sheet);
  // the map highlights the charged stretches of the selected route
  await expect.poll(() => page.evaluate(() => window.__map!.querySourceFeatures('toll-runs').length)).toBeGreaterThan(0);
  // inputs re-price: 6 axles
  const settings = await openRow(page, 'Truck, payment and fuel');
  await settings.getByLabel('Axles').selectOption('6');
  for (const el of await settings.locator(':is(button, select, input)').all()) {
    expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await closeSheet(page, settings);
  await expect(page.locator('.rc-rows')).toContainText('6 axles');
  await expect(hhCell(page, 'cost', 1).locator('.hh-sub')).toHaveText(/^tolls \$\d+ · fuel/);
  await expect(hhCell(page, 'cost', 1).locator('.hh-sub')).not.toHaveText(/tolls \$29(?!\d)/);
  sheet = await openRow(page, 'Tolls on this route');
  await expect(pa).toContainText('6 axles');
  await expect(pa.locator('.toll-amt')).toHaveText(/^\$\d+$/);
  await expect(pa).not.toContainText(/\$15(?!\d)/);
  await closeSheet(page, sheet);
  // touch targets (measured in one step: the card is drawn again as the climbs come in)
  const heights = await page.locator('.route-card').evaluate((el) => [...el.querySelectorAll(':is(.hh-side, .hh-chip, .rc-drive, .rc-rows button)')].map((b) => b.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThan(6);
  for (const ht of heights) expect(ht).toBeGreaterThanOrEqual(44);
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
  await expect(sides(page)).toHaveCount(2, { timeout: 15_000 });
  await setDeparture(page);
  await expect(tollsRow(page)).toContainText(/\$29(?!\d)/, { timeout: 15_000 });
  await expect(side(page, 1).locator('.hh-name')).toContainText(/avoids tolls/i);
  await expect(side(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(side(page, 0).locator('.hh-on')).toHaveText('On the map');
  // both are fully priced: the free route saves the tolls less its extra fuel
  const free = await sides(page).evaluateAll((els) => els.findIndex((e) => e.getAttribute('data-index') === '1'));
  await expect(hhCell(page, 'cost', free).locator('.hh-sub')).toHaveText(/^tolls none · fuel \$\d+$/);
  await expect(hhCell(page, 'cost', 1 - free).locator('.hh-sub')).toHaveText(/^tolls \$29 · fuel \$\d+$/);
  // no other choice to compare with
  await expect(page.locator('.route-card .hh-chip')).toHaveCount(0);
  // selecting the candidate keeps the comparison and swaps the selected route
  await side(page, 1).click();
  await expect(sides(page)).toHaveCount(2);
  await expect(side(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(side(page, 0)).toHaveAttribute('aria-pressed', 'false');
  await expect(tollsRow(page)).toContainText('No tolls');
  await expect(page.locator('.route-card .rc-drive')).toContainText(/Start driving on .*avoids tolls/i);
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
  await expect(sides(page)).toHaveCount(2, { timeout: 15_000 });
  await expect.poll(() => routeCount(page)).toBe(3);
  await expect(tollsRow(page)).toContainText('No tolls', { timeout: 15_000 });
  await setDeparture(page);
  // all three are free, and verified so (an unverified one would say "not verified")
  for (const i of [0, 1]) await expect(hhCell(page, 'cost', i).locator('.hh-sub')).toHaveText(/^tolls none · fuel \$\d+$/);
  await expect(page.locator('.rc-rows')).not.toContainText('not verified');
  const sheet = await openRow(page, 'Tolls on this route');
  await expect(sheet.locator('.toll-details')).toContainText('No tolled stretch on this route.');
  await closeSheet(page, sheet);
  const how = await openRow(page, 'How this is worked out');
  await expect(how).toContainText(HOW);
  await closeSheet(page, how);
  expect(avoid + m.avoid).toBe(0);
});

test('Split View: the floating sidebar leaves the chart and its drive controls reachable', async ({ page, context }) => {
  await page.setViewportSize(SPLIT);
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  await expect(page.locator('#app')).toHaveClass(/side-overlay/); // the Route view: the planner floats over the map, the chart is the band under it
  await expect(page.locator('.side-panel')).toBeVisible();
  const clear = async () => {
    const side = (await page.locator('.side-panel').boundingBox())!;
    const chart = (await page.locator('.profile-panel').boundingBox())!;
    expect(side.y + side.height).toBeLessThanOrEqual(chart.y);
    expect(chart.x).toBeGreaterThanOrEqual(0);
    expect(chart.x + chart.width).toBeLessThanOrEqual(SPLIT.width + 1);
  };
  await clear();
  await page.getByRole('button', { name: 'Expand elevation' }).click({ trial: true });
  // driving is started from the Route card in the floating sidebar; its bar and Stop sit above the chart, uncovered
  const [longitude, latitude] = await routePoint(page, 0.4);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude, latitude, accuracy: 10 });
  await page.locator('.route-card').getByRole('button', { name: 'Start driving' }).click();
  await expect(page.locator('.drive-bar')).toBeVisible();
  await expect.poll(() => along(page)).toBeGreaterThan(1000);
  await clear();
  await page.getByRole('button', { name: 'Stop', exact: true }).click({ trial: true });
  await page.getByRole('button', { name: 'Expand elevation' }).click({ trial: true });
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
  for (let i = 0; i < 8 && await spanButton.textContent() !== '10 mi'; i++) await spanButton.click();
  await expect(spanButton).toHaveText('10 mi');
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
  await startDrive(page);
  const expandBtn = page.getByRole('button', { name: 'Expand elevation' });
  if (await expandBtn.isVisible()) await expandBtn.click();
  await expect(back).toBeHidden(); // following the truck
  // move the chart to the start of the route, away from the truck (as a swipe would)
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

test('drive bar: hidden while planning; driving puts its four readings in one row above the chart; Stop gives the room back', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await mockAll(page);
  await page.goto('/?map&debug');
  await setRoute(page);
  const bar = page.locator('.drive-bar');
  await expect(bar).toBeHidden();
  const mapH = async () => (await page.locator('#map').boundingBox())!.height;
  const map0 = await mapH();
  await startDrive(page);
  const cells = await page.locator('.db-cell').evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { key: (e as HTMLElement).dataset.key, x: r.x, y: Math.round(r.y), right: r.right, f: getComputedStyle(e.querySelector('.db-num')!).fontSize };
  }));
  expect(cells.map((c) => c.key)).toEqual(['left', 'elev', 'grade', 'next']);
  // one row, left to right, none over the next
  expect(new Set(cells.map((c) => c.y)).size).toBe(1);
  for (let i = 1; i < cells.length; i++) expect(cells[i]!.x).toBeGreaterThanOrEqual(cells[i - 1]!.right);
  // the three figures share one number size
  expect(new Set(cells.slice(0, 3).map((c) => c.f)).size).toBe(1);
  // the bar sits above the chart, inside the chart band; the map gave it the room
  const barBox = (await bar.boundingBox())!;
  const chart = (await page.locator('.pp-chart').boundingBox())!;
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(chart.y + 1);
  await expect.poll(mapH).toBeLessThan(map0 - 40);
  const stop = bar.getByRole('button', { name: 'Stop', exact: true });
  expect((await stop.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await stop.click();
  await expect(bar).toBeHidden();
  expect(await page.evaluate(() => window.__store!.get().liveMode)).toBe('off');
  await expect.poll(mapH).toBe(map0);
  // not remembered as hidden: the next drive shows it again
  await startDrive(page);
  await expect(bar).toBeVisible();
});

