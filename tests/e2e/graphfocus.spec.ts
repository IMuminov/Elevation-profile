import { expect, test, type Browser, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, startDriving, waitForProfile } from './helpers';

const ROUTE = '-74.17240,40.73570;-87.90650,43.03500';
const SIZES: Array<[number, number]> = [[360, 780], [375, 667], [390, 844], [412, 915]];

async function phone(browser: Browser, w: number, h: number, scheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: scheme,
    baseURL: 'http://localhost:4173', serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto(`/?debug&tab=elevation&r=${ROUTE}`);
  await waitForProfile(page);
  return page;
}

/** Inner drawing rectangle (.u-over), the boxes around it, and what else is visible, after layout has settled. */
async function measure(page: Page) {
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const shown = (e: HTMLElement) => {
      const r = e.getBoundingClientRect();
      const st = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    };
    const vis = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].some(shown);
    const box = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };
    };
    const over = box('.pp-chart .u-over');
    const body = document.querySelector<HTMLElement>('.pp-body')!;
    return {
      vw: window.innerWidth, vh: window.innerHeight,
      plot: { ...over, w: Math.round(over.w), h: Math.round(over.h) },
      wrap: box('.pp-chart-wrap'), menu: box('.map-menu'), body: box('.pp-body'), nav: box('.nav-shell'),
      chips: [...document.querySelectorAll<HTMLElement>('.map-menu .mm-btn')].map((e) => ({ text: e.textContent, shown: shown(e), h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width })),
      // the header's buttons (chart span, full screen): each a 44 px target
      actions: [...document.querySelectorAll<HTMLElement>('.pp-head-actions button')].filter(shown).map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, x: r.left, y: r.top, r: r.right, b: r.bottom }; }),
      figs: [...document.querySelectorAll<HTMLElement>('.ec-fig')].map((e) => {
        const r = e.getBoundingClientRect();
        return { label: e.querySelector('.ec-fig-l')?.textContent ?? '', shown: shown(e), x: r.left, y: r.top, r: r.right, b: r.bottom, h: r.height, clipped: e.scrollWidth > e.clientWidth + 1 };
      }),
      bodyScroll: { scrollH: body.scrollHeight, clientH: body.clientHeight, overflowY: getComputedStyle(body).overflowY },
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      removed: document.querySelectorAll('.stats-strip, .overview, .pp-tile, .pp-steep').length, // gone with the redesign
      card: vis('.elev-card'), legend: vis('.pp-legend'), grip: vis('.sheet-handle'), map: vis('#map'),
      compact: (window.__chart as unknown as { isCompact(): boolean }).isCompact(),
    };
  });
}

for (const [w, h] of SIZES) {
  for (const land of [false, true]) {
    const [vw, vh] = land ? [h, w] : [w, h];
    test(`graph focus ${vw}x${vh}`, async ({ browser }, info) => {
      const page = await phone(browser, vw, vh);
      await expect(page.locator('#app')).toHaveClass(/graph-focus/); // the phone's Elevation view of the Map
      const m = await measure(page);
      expect(m.compact).toBe(true);
      expect([m.removed, m.legend, m.grip, m.map]).toEqual([0, false, false, false]);
      expect(m.overflowX).toBe(false);
      expect(m.plot.r).toBeLessThanOrEqual(m.vw);
      expect(m.plot.b).toBeLessThanOrEqual(m.vh);
      // the Route · Elevation switch on top, in the screen, each half a 44 px target, and the chart starts under it
      expect(m.chips.map((c) => c.text)).toEqual(['Route', 'Elevation']);
      for (const c of m.chips) {
        expect(c.shown).toBe(true);
        expect(c.h).toBeGreaterThanOrEqual(44);
        expect(c.w).toBeGreaterThanOrEqual(44);
      }
      expect(m.menu.x).toBeGreaterThanOrEqual(0);
      expect(m.menu.r).toBeLessThanOrEqual(m.vw);
      expect(m.wrap.y).toBeGreaterThanOrEqual(m.menu.b);
      expect(m.actions.length).toBeGreaterThanOrEqual(2);
      for (const a of m.actions) {
        expect(a.w).toBeGreaterThanOrEqual(44);
        expect(a.h).toBeGreaterThanOrEqual(44);
        expect(a.r).toBeLessThanOrEqual(m.vw);
        // not under the switch
        expect(a.y >= m.menu.b || a.x >= m.menu.r).toBe(true);
      }
      if (!land) {
        // the chart's card is about 42% of the screen's height (mappage.css) and spans the screen but for its gutters;
        // the drawing fills most of it
        const want = Math.min(400, Math.max(230, 0.42 * m.vh));
        expect(Math.abs(m.wrap.h - want)).toBeLessThanOrEqual(2);
        expect(m.wrap.w).toBeGreaterThanOrEqual(m.vw - 24);
        expect(m.plot.w / m.wrap.w).toBeGreaterThanOrEqual(0.7);
        expect(m.plot.h / m.wrap.h).toBeGreaterThanOrEqual(0.7);
        // the Elevation card under the chart: its four figures, inside the screen's width, none clipped or overlapping
        expect(m.card).toBe(true);
        expect(m.figs.map((f) => f.label)).toEqual(['Total climb', 'Total descent', 'Highest point', 'Steepest']);
        for (const f of m.figs) {
          expect(f.shown).toBe(true);
          expect(f.y).toBeGreaterThanOrEqual(m.wrap.b);
          expect(f.x).toBeGreaterThanOrEqual(0);
          expect(f.r).toBeLessThanOrEqual(m.vw);
          expect(f.h).toBeGreaterThanOrEqual(44);
          expect(f.clipped).toBe(false);
        }
        expect(m.figs[1]!.x).toBeGreaterThanOrEqual(m.figs[0]!.r);
        expect(m.figs[2]!.y).toBeGreaterThanOrEqual(m.figs[0]!.b);
        // chart and card scroll together, above the page bar; the last figure can be brought fully into view
        expect(m.bodyScroll.overflowY).toBe('auto');
        expect(m.body.b).toBeLessThanOrEqual(m.nav.y + 0.5);
        await page.locator('.ec-fig').last().scrollIntoViewIfNeeded();
        const last = (await page.locator('.ec-fig').last().boundingBox())!;
        expect(last.y + last.height).toBeLessThanOrEqual(m.body.b + 0.5);
        await page.locator('.pp-body').evaluate((e) => { e.scrollTop = 0; });
      } else {
        // a rotated phone: the chart alone
        expect(m.card).toBe(false);
        expect(m.bodyScroll.scrollH).toBeLessThanOrEqual(m.bodyScroll.clientH);
        expect(m.plot.h / m.vh).toBeGreaterThanOrEqual(0.55);
        expect(m.plot.w / m.vw).toBeGreaterThanOrEqual(0.7);
      }
      info.annotations.push({ type: 'plot', description: `${vw}x${vh}: ${m.plot.w}x${m.plot.h} (${Math.round((100 * m.plot.w) / vw)}% w, ${Math.round((100 * m.plot.h) / vh)}% h)` });
      await page.screenshot({ path: `tests/e2e/shots/gf-${vw}x${vh}.png` });
      await page.context().close();
    });
  }
}

test('one y label (the top), rotation keeps the view, Route is one tap away and the map returns', async ({ browser }) => {
  const page = await phone(browser, 390, 844);
  const labels = () => page.evaluate(() => {
    const u = (window.__chart as unknown as { u: { axes: unknown[]; scales: { x: { min: number; max: number }; y: { min: number; max: number } } } }).u;
    return { y: u.scales.y, x: u.scales.x };
  });
  const before = await labels();
  // pan: set a window, rotate twice, then back
  await page.evaluate(() => window.__chart!.setWindow(100_000, 400_000));
  const win0 = await page.evaluate(() => window.__chart!.getWindow());
  const store0 = await page.evaluate(() => JSON.stringify(window.__store!.get().routes.length));
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const win1 = await page.evaluate(() => window.__chart!.getWindow());
  expect(Math.abs(win1[0] - win0[0])).toBeLessThan(2);
  expect(Math.abs(win1[1] - win0[1])).toBeLessThan(2);
  expect(await page.evaluate(() => JSON.stringify(window.__store!.get().routes.length))).toBe(store0);
  const after = await labels();
  expect((after.y.min + after.y.max) / 2).toBeCloseTo((after.y.min + after.y.max) / 2);
  expect(before.y.max).toBeGreaterThan(before.y.min);
  // one elevation label, at the top of the range, and one distance label, at its end: nothing crowds the corner
  const splits = () => page.evaluate(() => {
    const u = (window.__chart as unknown as { u: { axes: Array<{ _splits?: number[] }>; scales: { x: { max: number }; y: { max: number } } } }).u;
    return { x: u.axes[0]!._splits ?? [], y: u.axes[1]!._splits ?? [], xMax: u.scales.x.max, yMax: u.scales.y.max };
  });
  const s0 = await splits();
  expect(s0.y).toEqual([s0.yMax]);
  expect(s0.x).toEqual([s0.xMax]);
  // units change keeps graph focus and the one label
  await page.evaluate(() => window.__store!.set({ units: 'metric' }));
  await page.waitForTimeout(300);
  expect((await splits()).y).toHaveLength(1);
  // the map is one tap away (the Route half of the switch, still at the top over the graph) and returns at its
  // correct size
  await expect(page).toHaveURL(/tab=map/); // the old ?tab=elevation address was rewritten
  const route = page.locator('.map-menu [data-mode="route"]');
  await expect(route).toBeVisible();
  expect((await route.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await route.click();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#app')).not.toHaveClass(/graph-focus/);
  await expect(page.locator('.drive-bar')).toBeHidden(); // not driving: no bar of empty readings
  const box = await page.locator('#map canvas').first().boundingBox();
  expect(box!.width).toBeGreaterThan(300);
  // Elevation is one of the Map's two views: its half of the switch brings the graph back, and the switch fits beside
  // the map controls
  const chips = page.locator('.map-menu .mm-btn');
  await expect(chips).toHaveText(['Route', 'Elevation']);
  const last = (await chips.last().boundingBox())!;
  const menu = (await page.locator('.map-menu').boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(menu.x + menu.width + 0.5);
  await page.locator('.map-menu [data-mode="elevation"]').click();
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#app')).toHaveClass(/graph-focus/);
  // the Map item of the bar also leaves the graph
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Map' }).click();
  await expect(page.locator('#map')).toBeVisible();
  expect(await page.evaluate(() => window.__store!.get().mapMode)).toBe('route');
  await page.context().close();
});

test('no route: one Plan a route action that opens the planner; hidden controls are not focusable', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, baseURL: 'http://localhost:4173', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await page.goto('/?debug&tab=elevation');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
  const plan = page.getByRole('button', { name: 'Plan a route' });
  await expect(plan).toBeVisible();
  await expect(page.locator('.map-menu [data-mode="elevation"]')).toBeVisible(); // the view switch stays over the graph
  await plan.click();
  await expect(page).toHaveURL(/tab=map/);
  await expect(page.locator('.map-menu [data-mode="route"]')).toHaveAttribute('aria-pressed', 'true');
  // the planner is open with its Start field focused
  await expect(page.getByRole('combobox', { name: 'Start' })).toBeFocused();
  await page.locator('.map-menu [data-mode="elevation"]').click();
  await expect(page.locator('#app')).toHaveClass(/graph-focus/);
  // nothing hidden can take focus: tab through and make sure we only land on visible controls
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const ok = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body) return true;
      const r = a.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(a).visibility !== 'hidden';
    });
    expect(ok).toBe(true);
  }
  await ctx.close();
});

test('dark theme, flat ends, live position: one label per axis, the running distance tag hides the end label under it', async ({ browser }) => {
  const page = await phone(browser, 390, 844, 'dark');
  const axes = () => page.evaluate(() => {
    const u = (window.__chart as unknown as { u: { axes: Array<{ _splits?: number[]; _values?: string[] }> } }).u;
    return { y: u.axes[1]!._splits!.length, x: u.axes[0]!._values ?? [] };
  });
  await page.evaluate(() => window.__chart!.setPosition(300_000));
  await page.waitForTimeout(300);
  const a = await axes();
  expect(a.y).toBe(1);
  expect(a.x).toHaveLength(1);
  expect(a.x[0]).not.toBe('');
  // the truck at the end of the visible range: its tag takes the end label's place
  const [, end] = await page.evaluate(() => window.__chart!.getWindow());
  await page.evaluate((d) => window.__chart!.setPosition(d - 100), end);
  await page.waitForTimeout(300);
  expect((await axes()).x).toEqual(['']);
  await expect(page.locator('.pp-chart canvas').first()).toBeVisible();
  await page.screenshot({ path: 'tests/e2e/shots/gf-dark.png' });
  await page.context().close();
});

test('a landscape phone is still a phone when its browser reports a fine pointer or a tall viewport: the phone layout, not the workspace', async ({ browser }) => {
  // touch phone screen, but the browser reports a fine pointer and a 600 px tall landscape viewport
  const ctx = await browser.newContext({
    viewport: { width: 915, height: 600 }, screen: { width: 412, height: 915 }, hasTouch: true, isMobile: false, baseURL: 'http://localhost:4173', serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await mockMapNetwork(page); await mockGeocodeAndRoute(page);
  await page.goto(`/?debug&tab=elevation&r=${ROUTE}`);
  await waitForProfile(page);
  await expect(page.locator('#app')).toHaveClass(/graph-focus/);
  // the phone's arrangement: no docked side panel and chart band, the switch on top and the Elevation card under the chart
  await expect(page.locator('#app')).not.toHaveClass(/workspace/);
  await expect(page.locator('.profile-panel')).toHaveClass(/sheet/);
  await expect(page.locator('.profile-panel')).not.toHaveClass(/dock/);
  expect(await page.evaluate(() => (window.__chart as unknown as { isCompact(): boolean }).isCompact())).toBe(true);
  await expect(page.locator('.map-menu [data-mode="route"]')).toBeVisible();
  const chart = (await page.locator('.pp-chart-wrap').boundingBox())!;
  const card = (await page.locator('.elev-card').boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(chart.y + chart.height);
  expect(Math.abs(card.x - chart.x)).toBeLessThan(2); // under the chart, not beside it in a side panel
  await ctx.close();
});

test('full screen button on the phone Elevation view hides the page bar and gives the graph the room; it is not on the Map', async ({ browser }) => {
  const page = await phone(browser, 390, 844);
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const full = page.getByRole('button', { name: 'Full screen' });
  await expect(full).toBeVisible();
  expect((await full.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await expect(nav).toBeVisible();
  const before = (await page.locator('.pp-chart').boundingBox())!.height;
  await full.click();
  await expect(nav).toBeHidden();
  await expect.poll(async () => (await page.locator('.pp-chart').boundingBox())!.height).toBeGreaterThan(before + 40);
  await expect(page.locator('.elev-card')).toBeHidden(); // full screen is the chart alone
  const exit = page.getByRole('button', { name: 'Exit full screen' });
  await expect(exit).toHaveAttribute('aria-pressed', 'true');
  await exit.click();
  await expect(nav).toBeVisible();
  await expect.poll(async () => (await page.locator('.pp-chart').boundingBox())!.height).toBeLessThan(before + 5);
  await expect(page.locator('.elev-card')).toBeVisible();
  // full screen is the graph alone (no view switch either); going back to the map ends it, and the map has no such button
  await full.click();
  await expect(nav).toBeHidden();
  await expect(page.locator('.map-menu')).toBeHidden();
  await page.evaluate(() => window.__store!.set({ mapMode: 'route' })); // as the Map item, or driving's own switch, do
  await expect(nav).toBeVisible();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('.pp-full')).toBeHidden();
  await page.context().close();
});

test('the live city name sits in the free room of the distance-label row, stays put, and changes only for a new city', async ({ browser }) => {
  // 430 wide: the drive bar's column takes 64 px beside the chart, and the name needs what is left after the next state
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, baseURL: 'http://localhost:4173', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-12-09T15:00:00Z') });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  let city: 'Newark' | 'Toledo' = 'Newark';
  const asked: string[] = [];
  await page.route('**/photon.komoot.io/reverse**', (r) => {
    asked.push(new URL(r.request().url()).search);
    const props = city === 'Newark' ? { city: 'Newark', state: 'New Jersey' } : { city: 'Toledo', state: 'Ohio' };
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ features: [{ properties: { ...props, countrycode: 'US' }, geometry: { type: 'Point', coordinates: [0, 0] } }] }) });
  });
  await page.goto(`/?debug&tab=elevation&r=${ROUTE}`);
  await waitForProfile(page);
  const label = page.locator('.pp-city');
  await expect(label).toBeHidden(); // not driving: no name
  const fix = (lng: number, lat: number) => page.evaluate(([x, y]) => window.__store!.set({
    liveMode: 'gps', position: { lngLat: [x!, y!], accuracy: 5, heading: 90, speed: 25, timestamp: Date.now() },
  }), [lng, lat]);
  await fix(-74.1724, 40.7357);
  await expect(label).toHaveAttribute('title', 'Newark, NJ');
  // to its right: the miles to the next state line, an arrow and the state ("150 mi → AZ")
  const next = page.locator('.pp-city-next');
  await expect(next).toHaveText(/^(<1|\d[\d,]*) mi → (?!NJ)[A-Z]{2}$/);
  const nameBox = (await page.locator('.pp-city-name').boundingBox())!;
  const nextBox = (await next.boundingBox())!;
  expect(nextBox.x).toBeGreaterThanOrEqual(nameBox.x + nameBox.width);
  await page.locator('.pp-chart-wrap').screenshot({ path: 'tests/e2e/shots/gf-city-next-state.png' });
  const where = async () => (await label.boundingBox())!;
  const plot = async () => (await page.locator('.pp-chart .u-over').boundingBox())!;
  const b0 = await where();
  const p0 = await plot();
  // below the plot (the axis row), inside it horizontally and clear of the end label at its right edge
  expect(b0.x).toBeGreaterThanOrEqual(p0.x);
  expect(b0.x + b0.width).toBeLessThan(p0.x + p0.width - 8);
  expect(b0.y).toBeGreaterThanOrEqual(p0.y + p0.height);
  // the same place a few kilometres on: no new request answer, same name, same row
  await page.clock.runFor(20_000);
  await fix(-74.14, 40.74);
  await page.clock.runFor(1000);
  await expect(label).toHaveAttribute('title', 'Newark, NJ');
  const b1 = await where();
  expect(Math.abs(b1.y - b0.y)).toBeLessThan(1);
  expect(b1.x + b1.width).toBeLessThan(p0.x + p0.width - 8);
  // a new city appears
  city = 'Toledo';
  await page.clock.runFor(20_000);
  await fix(-83.5, 41.65);
  await expect(label).toHaveAttribute('title', 'Toledo, OH');
  const b2 = await where();
  expect(Math.abs(b2.y - b0.y)).toBeLessThan(1);
  expect(asked.length).toBeGreaterThanOrEqual(2);
  // driving stops: the name goes away
  await page.evaluate(() => window.__store!.set({ liveMode: 'off', position: null }));
  await expect(label).toBeHidden();
  await ctx.close();
});

// upright and rotated: two tests, so one arrangement's failure does not hide the other's result
for (const [vw, vh] of [[360, 780], [780, 360]] as const) {
  test(`while driving, the drive bar is a slim column left of the chart in the Elevation view (${vw}x${vh}): temperature, wind, grade; no words, no Stop; nothing cut off or covered`, async ({ browser }) => {
    const page = await phone(browser, vw, vh);
    const bar = page.locator('.drive-bar');
    await expect(bar).toBeHidden(); // planning: no bar
    await startDriving(page, [-74.1724, 40.7357]); // the route's start (made up for the test)
    await expect(page.locator('#app')).toHaveClass(/graph-focus/);
    await expect(bar).toBeVisible();
    await expect(bar.locator('.db-cell[data-key="grade"] .db-num')).toContainText(/\d/);
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const box = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
      const q = (sel: string) => box(document.querySelector(sel)!);
      return {
        vw: window.innerWidth, vh: window.innerHeight,
        bar: q('.drive-bar'), menu: q('.map-menu'), wrap: q('.pp-chart-wrap'), plot: q('.pp-chart .u-over'), nav: q('.nav-shell'),
        cells: [...document.querySelectorAll<HTMLElement>('.drive-bar .db-cell')].map((e) => ({
          key: e.dataset.key, ...box(e),
          // a figure wider than its cell would run under its neighbour
          cut: [...e.querySelectorAll<HTMLElement>('.db-num, .db-sub')].some((n) => n.getBoundingClientRect().right > e.getBoundingClientRect().right + 1),
        })),
        stops: document.querySelectorAll('.db-stop').length,
        labels: document.querySelectorAll('.db-label').length,
        // the chart header's buttons (chart span, full screen) that lie over the column
        overBar: [...document.querySelectorAll<HTMLElement>('.pp-head-actions button')].filter((e) => {
          const a = e.getBoundingClientRect(), s = document.querySelector('.drive-bar')!.getBoundingClientRect();
          return a.width > 0 && a.height > 0 && a.left < s.right && a.right > s.left && a.top < s.bottom && a.bottom > s.top;
        }).map((e) => e.getAttribute('aria-label')),
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    expect(m.cells.map((c) => c.key)).toEqual(['temp', 'wind', 'grade']);
    expect(m.stops).toBe(0);
    expect(m.labels).toBe(0);
    for (const c of m.cells) {
      expect(c.w).toBeGreaterThan(0);
      expect(c.h).toBeGreaterThan(0);
      expect(c.x).toBeGreaterThanOrEqual(m.bar.x);
      expect(c.r).toBeLessThanOrEqual(m.bar.r + 0.5);
      expect(c.cut, `${c.key} at ${vw}x${vh}`).toBe(false);
    }
    // a slim column on the left, under the switch, inside the screen, left of the chart and not over it
    expect(m.bar.w).toBeLessThanOrEqual(64);
    expect(m.bar.x).toBeGreaterThanOrEqual(0);
    expect(m.bar.y).toBeGreaterThanOrEqual(m.menu.b - 0.5);
    expect(m.bar.b).toBeLessThanOrEqual(m.vh);
    expect(m.bar.r).toBeLessThanOrEqual(m.wrap.x + 0.5);
    expect(m.overflowX).toBe(false);
    expect(m.overBar, 'buttons lying over the column').toEqual([]);
    // the chart is still a chart beside the column, and it ends inside the screen
    expect(m.plot.h, `plot height at ${vw}x${vh}`).toBeGreaterThanOrEqual(100);
    expect(m.plot.b).toBeLessThanOrEqual(m.vh);
    // driving ends with the same event the Route card's button sends (the bar has no Stop of its own)
    await page.evaluate(() => window.dispatchEvent(new Event('ep:stop-nav')));
    await expect.poll(() => page.evaluate(() => window.__store!.get().liveMode)).toBe('off');
    await expect(bar).toBeHidden();
    await page.context().close();
  });
}
