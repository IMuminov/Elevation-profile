import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { daysFrom, FOUR_WEEKS } from '../unit/habits/daysKit';
import { fakeAndroidApp, goTab, mockGeocodeAndRoute, mockMapNetwork, settled } from './helpers';

// Settings → Driving habits, inside a made-up Android app. Every load, day, place and tightness number here is made up.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const FACTS = daysFrom(FOUR_WEEKS);
const H = 3_600_000;
const BANDS = ['11', '13', '16', '41', '57'];

/** "12/08/2026 14:00" on the Central clock (UTC-6 in December). */
const central = (ts: number): string => {
  const d = new Date(ts - 6 * H).toISOString();
  return `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
};
const stopAt = (when: string, city: string, state: string) => ({ when, address: `1 Test Rd ${city}, ${state}`, zip: '00000', city, state });

const edits: Record<string, object> = {};
// one load on each of eight made-up days; the appointment is a little before or after the made-up arrival
const DONE = FOUR_WEEKS.slice(-9, -1).map((r, i) => {
  const [date, startH, ...legs] = r;
  const start = Date.parse(`${date}T00:00:00Z`) + startH * H;
  const hours = legs.reduce((a, x) => a + x, 0), arrive = start + hours * H;
  const driving = legs.filter((_, k) => k % 2 === 0).reduce((a, x) => a + x, 0);
  const id = `L${i}`, late = i % 3 === 0;
  edits[id] = { v: 1, pickupTs: start - H / 2, pickupEndTs: start, deliveryTs: arrive, deliveryEndTs: arrive + H / 2 };
  return {
    id, loadNo: null, broker: null, rate: null, weight: null, equipment: null, commodity: null,
    pickup: stopAt(central(start - H / 2), 'Amarillo', 'TX'), delivery: stopAt(central(arrive + (late ? -H : H)), 'Joplin', 'MO'),
    miles: { deadhead: null, loaded: Math.round(driving * 70), total: null },
  };
});
const AHEAD = {
  id: 'next', loadNo: null, broker: null, rate: null, weight: null, equipment: null, commodity: null,
  pickup: stopAt('12/22/2026 08:00', 'Tulsa', 'OK'), delivery: stopAt('12/23/2026 09:00', 'Columbus', 'OH'), miles: { deadhead: null, loaded: 800, total: null },
};

async function boot(page: Page, opts: { app?: boolean; login?: boolean; path?: string } = {}): Promise<string[]> {
  const sent: string[] = [];
  await page.clock.install({ time: new Date('2026-12-20T18:00:00Z') });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE' };
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.route('**/stops/pilot-flying-j.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ stops: [] }) }));
  await page.route(`${API}/**`, (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (req.method() !== 'GET') sent.push(`${new URL(req.url()).pathname} ${req.postData() ?? ''}`);
    const days = new URL(req.url()).pathname.endsWith('/trip/days');
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(days ? { tz: 'America/Chicago', devices: [], days: [] } : { loads: [...DONE, AHEAD], fuelups: [] }) });
  });
  if (opts.app !== false) await fakeAndroidApp(page);
  await page.addInitScript(([list, fixes, login]) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      if (login) localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
      localStorage.setItem('ep:safety-ack', '1');
      localStorage.setItem('ep:work:edits:v1', JSON.stringify(fixes));
    }
    const open = indexedDB.open('ep-trip', 2);
    open.onupgradeneeded = () => { for (const n of ['days', 'summaries', 'facts']) if (!open.result.objectStoreNames.contains(n)) open.result.createObjectStore(n); };
    open.onsuccess = () => {
      const tx = open.result.transaction('facts', 'readwrite');
      for (const f of list as { deviceId: string; date: string }[]) tx.objectStore('facts').put(f, `facts:${f.deviceId}:${f.date}`);
      tx.oncomplete = () => open.result.close();
    };
  }, [FACTS, edits, opts.login !== false] as const);
  await page.goto(opts.path ?? '/?debug&tab=settings');
  return sent;
}

const settings = (page: Page) => page.locator('.ns-page[data-page="settings"]');
const top = (page: Page) => settings(page).locator('.ns-layer:not([data-leaving])').last();
const back = (page: Page) => top(page).locator('.ns-back').click();
async function openHub(page: Page): Promise<void> {
  await settings(page).getByRole('button', { name: /^Driving habits/ }).click();
  await expect(top(page).locator('.hb-results')).toHaveAttribute('data-phase', 'ready', { timeout: 20_000 });
}
async function typeNumbers(page: Page): Promise<void> {
  await top(page).getByRole('button', { name: 'Type my numbers' }).click();
  const fields = top(page).getByRole('textbox');
  for (const [i, v] of BANDS.entries()) await fields.nth(i).fill(v);
  await top(page).getByRole('button', { name: 'Save numbers' }).click();
  await expect(top(page).locator('.hb-results')).toHaveAttribute('data-phase', 'ready', { timeout: 20_000 });
}
const open = (page: Page, name: string) => top(page).locator(`[data-habits="${name}"]`).click();

test('in a plain browser nothing about habits appears', async ({ page }) => {
  await boot(page, { app: false });
  await expect(settings(page).getByRole('button', { name: /^Fuel model/ })).toBeVisible();
  await expect(settings(page)).not.toContainText(/habits/i);
  await goTab(page, 'log');
  const log = page.locator('.ns-page[data-page="log"]');
  await expect(log.getByRole('button', { name: 'Fill up', exact: true })).toBeVisible();
  await expect(log.getByRole('tab')).toHaveCount(0);
  await expect(page.locator('.dr-page')).toHaveCount(0);
});

test('in the app: numbers typed once, then past loads, loads ahead, facts, the check and the switch', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  // notes what each worker answers, to see the habits were worked out off the page's thread
  await page.addInitScript(() => {
    const answers: boolean[] = [];
    (window as unknown as { __answers: boolean[] }).__answers = answers;
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (/\/worker-/.test(String(url))) this.addEventListener('message', (e: MessageEvent<unknown>) => answers.push(e.data !== null));
      }
    };
  });
  const sent = await boot(page);
  await openHub(page);
  expect(await page.evaluate(() => (window as unknown as { __answers: boolean[] }).__answers)).toEqual([true]);
  await expect(top(page)).toContainText('Your tightness numbers are not set');
  await typeNumbers(page);
  await expect(top(page)).not.toContainText('Your tightness numbers are not set');

  await open(page, 'past');
  const past = top(page).locator('.hb-card');
  await expect(past).toHaveCount(8);
  await expect(past.first()).toContainText('Amarillo, TX → Joplin, MO');
  await expect(past.first().locator('.hb-pill')).toBeVisible();
  await expect(top(page).locator('.hb-result[data-tone="bad"]').first()).toContainText(/^Late \d/);
  await expect(top(page).locator('.hb-result[data-tone="ok"]').first()).toContainText(/Early|On time/);
  await back(page);

  await open(page, 'ahead');
  const next = top(page).locator('.hb-card[data-load="next"]');
  await expect(next).toContainText('Tulsa, OK → Columbus, OH');
  await expect(next).toContainText(/Arrival|Earliest/);
  await expect(next).toContainText('Leave Dec 22');
  await back(page);

  await open(page, 'facts');
  await top(page).locator('[data-group="speed"]').click();
  await expect(top(page).locator('.hb-fact').first()).toContainText(/From \d+ loads|Not learned yet/);
  await back(page);
  await back(page);
  await open(page, 'report');
  await expect(top(page)).toContainText('Usually off by');
  await back(page);
  await open(page, 'skipped');
  await expect(top(page)).toContainText(/reason shown/);
  await back(page);

  await top(page).getByRole('switch', { name: /Use my habits/ }).click();
  await expect(top(page).locator('.hb-results')).toHaveAttribute('data-phase', 'ready', { timeout: 20_000 });
  await open(page, 'ahead');
  await expect(top(page)).toContainText('Your habits are off, so this is the plain estimate.');
  await back(page);

  await open(page, 'from');
  await page.getByLabel('Count only loads finished on or after').fill('2026-12-14');
  await page.locator('.ns-sheet').getByRole('button', { name: 'Save' }).click();
  await expect(top(page).locator('.hb-results')).toHaveAttribute('data-phase', 'ready', { timeout: 20_000 });
  await open(page, 'skipped');
  await expect(top(page)).toContainText('Before the “Learn from” date');

  const text = await top(page).innerText();
  expect(text).not.toMatch(/percentile|backtest|\bmodel\b|\bbias\b|NaN|undefined|Infinity/i);
  expect(sent.join('\n')).not.toMatch(/driver|habit|learnFrom|veryTight|hoursPer1000/i);
});

test('logged out it says so; logging out erases what the habits kept', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await boot(page);
  await openHub(page);
  await typeNumbers(page);
  await back(page);
  await page.evaluate(() => localStorage.setItem('ep:launches:v1', '{}'));
  await settings(page).getByRole('button', { name: /^Load-board bot/ }).click();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(settings(page).getByRole('button', { name: /^Load-board bot/ })).toContainText('Log in');
  expect(await page.evaluate(() => ['ep:driver-bands', 'ep:driver-prefs', 'ep:launches:v1'].map((k) => localStorage.getItem(k)))).toEqual([null, null, null]);
  await settings(page).getByRole('button', { name: /^Driving habits/ }).click();
  await expect(top(page)).toContainText('Log in on the Weeks page to see your driving habits.');
  await top(page).getByRole('button', { name: 'Open Weeks' }).click();
  await expect(page.locator('.ns-page[data-page="weeks"]')).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`the screens fit a phone and an iPad, axe clean (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 402, height: 874 });
    await boot(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await openHub(page);
    const shots = process.env.HABIT_SHOTS;
    const check = async (name: string): Promise<void> => {
      for (const [device, width, height] of [['phone', 402, 874], ['ipad', 1032, 1376]] as const) {
        await page.setViewportSize({ width, height });
        const body = top(page).locator('.ns-layer-body');
        expect(await body.evaluate((e) => e.scrollWidth <= e.clientWidth), `${name} ${device}`).toBe(true);
        for (const b of await body.locator('button, summary, input').all()) expect((await b.boundingBox())!.height, `${name} ${device}`).toBeGreaterThanOrEqual(43.5);
        if (shots) await page.screenshot({ path: `${shots}/${name}-${device}-${theme}.png` });
      }
      await page.setViewportSize({ width: 402, height: 874 });
      await settled(page);
      const r = await new AxeBuilder({ page }).include('.ns-page[data-page="settings"] .ns-layer:last-child').analyze();
      expect(r.violations.map((v) => `${name} ${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    };
    if (shots) await page.screenshot({ path: `${shots}/hub-unset-phone-${theme}.png` });
    await top(page).getByRole('button', { name: 'Type my numbers' }).click();
    await check('numbers');
    await back(page);
    await typeNumbers(page);
    await check('hub');
    for (const [name, key] of [['past', 'past'], ['ahead', 'ahead'], ['report', 'report'], ['skipped', 'skipped']] as const) {
      await open(page, key);
      await check(name);
      await back(page);
    }
    await open(page, 'facts');
    await check('facts');
    await top(page).locator('[data-group="driving"]').click();
    const chart = top(page).locator('summary').first();
    if (await chart.count()) await chart.click();
    await check('facts-driving');
  });
}
