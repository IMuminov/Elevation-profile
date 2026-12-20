import { gunzipSync } from 'node:zlib';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, openTripSub } from './helpers';
import { buildFacts } from '../unit/work/factsKit';

// Weeks Part 10: the bot keeps the derived data. Two browser profiles share one made-up bot (the rules of
// load-board-bot src/work.js and src/facts.js, in memory). The first has the truck phone's day facts and adds a cost;
// the second, logged in with nothing on it, shows the same trips and the same cost, and never asks for a raw day.
// Everything is made up. "Now" is Wed 2026-12-09 10:00 in New York.
const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const base = { broker: 'Example Broker', weight: null, equipment: null, commodity: null, text: 'Load# x', addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z' };
const stopOf = (when: string, address: string, zip: string) => ({ when, address, zip });
const LIVE = { ...base, id: 'W1', loadNo: 'W1', rate: 2400, pickup: stopOf('12-08-2026 08:00', '100 TEST RD JERSEY CITY, NJ 07097', '07097'), delivery: stopOf('12-10-2026 18:00', '500 E SAMPLE AVE OAK CREEK, WI 53154', '53154'), miles: { deadhead: 40, loaded: 870, total: 910 } };
const LAST = { ...base, id: 'W3', loadNo: 'W3', rate: 1500, pickup: stopOf('12-02-2026 08:00', '10 MAIN ST DALLAS, TX 75201', '75201'), delivery: stopOf('12-03-2026 09:00', '500 PEACHTREE ST ATLANTA, GA 30303', '30303'), miles: { deadhead: 20, loaded: 780, total: 800 } };
const FACTS = buildFacts({
  device: 'E2E-PHONE', start: '2026-12-08T12:00:00Z', lng: -74.07, lat: 40.7, zones: [['2026-12-08T00:00:00Z', 'America/New_York']],
  legs: [
    { stand: true, until: '2026-12-08T15:00:00Z' },
    { drive: -80, until: '2026-12-08T21:00:00Z' },
    { stand: true, until: '2026-12-09T07:00:00Z', engine: [['on', '2026-12-08T23:00:00Z'], ['off', '2026-12-09T07:00:00Z']] },
    { drive: -82.5, until: '2026-12-09T11:00:00Z' },
    { stand: true, until: '2026-12-09T11:40:00Z' },
    { drive: -83.5, until: '2026-12-09T15:00:00Z' },
  ],
});

interface Bot { posts: string[]; costs: { v: 1; rev: number; costs: unknown; mileage: unknown } | null; edits: Record<string, unknown>; enrich: Record<string, unknown>; facts: Map<string, { body: string; rows: number; madeAt: number }>; rawAsked: string[] }
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-allow-methods': 'GET, POST, PUT' };

async function serveBot(ctx: BrowserContext, bot: Bot): Promise<void> {
  await ctx.route(`${API}/**`, (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const send = (body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (path === '/loads') return send({ loads: [LAST, LIVE], fuelups: [], work: { edits: bot.edits, enrich: bot.enrich, costs: bot.costs } });
    // the phone recorded the two days of the facts
    if (path === '/trip/days') return send({ tz: 'America/New_York', devices: ['E2E-PHONE'], days: FACTS.map((f) => ({ date: f.date, device: f.deviceId, points: f.rows })) });
    if (path.startsWith('/trip/day/') || path === '/trip/object') { bot.rawAsked.push(path); return send({ error: 'not_found' }, 404); }
    if (path === '/trip/facts') return send({ facts: [...bot.facts.entries()].map(([k, f]) => ({ device: k.split('/')[0], date: k.split('/')[1], rows: f.rows, madeAt: f.madeAt })) });
    const facts = /^\/trip\/facts\/([^/]+)\/([\d-]+)$/.exec(path);
    if (facts) {
      const key = `${facts[1]}/${facts[2]}`;
      if (req.method() === 'GET') { const f = bot.facts.get(key); return f ? r.fulfill({ contentType: 'application/json', headers: cors, body: f.body }) : send({ error: 'not_found' }, 404); }
      const raw = req.postDataBuffer() ?? Buffer.alloc(0);
      const body = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString('utf8');
      const f = JSON.parse(body) as { rows: number; madeAt: number };
      bot.facts.set(key, { body, rows: f.rows, madeAt: f.madeAt });
      return send({ saved: true });
    }
    if (path === '/work/costs') {
      const b = req.postDataJSON() as { baseRev: number; costs: unknown; mileage: unknown };
      const rev = bot.costs?.rev ?? 0;
      if (b.baseRev !== rev) return send({ error: 'conflict', costs: bot.costs }, 409);
      bot.costs = { v: 1, rev: rev + 1, costs: b.costs, mileage: b.mileage };
      bot.posts.push(`costs ${b.baseRev}`);
      return send({ saved: true, costs: bot.costs });
    }
    const w = /^\/work\/(edits|enrich)\/(.+)$/.exec(path);
    if (w) { (w[1] === 'edits' ? bot.edits : bot.enrich)[decodeURIComponent(w[2]!)] = req.postDataJSON(); return send({ saved: true }); }
    return send({ error: 'not_found' }, 404);
  });
}

async function open(ctx: BrowserContext, bot: Bot, o: { facts?: boolean } = {}): Promise<Page> {
  await serveBot(ctx, bot);
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-12-09T15:00:00Z'));
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  if (o.facts) {
    await page.addInitScript((facts) => {
      const req = indexedDB.open('ep-trip', 2);
      req.onupgradeneeded = () => { for (const n of ['days', 'summaries', 'facts']) if (!req.result.objectStoreNames.contains(n)) req.result.createObjectStore(n); };
      req.onsuccess = () => {
        const tx = req.result.transaction('facts', 'readwrite');
        for (const f of facts) tx.objectStore('facts').put(f, `facts:${f.deviceId}:${f.date}`);
        tx.oncomplete = () => req.result.close();
      };
    }, FACTS);
  }
  await page.addInitScript(() => {
    localStorage.setItem('ep:safety-ack', '1');
    localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'tg', value: 'abc' }));
  });
  await page.goto('/?tab=weeks');
  // the Week view (the page opens on Trips when no view is remembered)
  await weeks(page).getByRole('tab', { name: 'Week', exact: true }).click();
  return page;
}
const weeks = (page: Page) => page.locator('.ns-page[data-page="weeks"]');
/** The stop rows of W1, on its Stops and phases screen (design C). */
const STOPS = '.wk-trip-sub[data-trip="W1"][data-sub="time"] .wk-stop';
const hero = (page: Page) => weeks(page).locator('.wk-hero .wk-hero-value');

test.describe('the bot keeps the derived data (Part 10)', () => {
  test.skip(({ isMobile }) => isMobile, 'two browser profiles: once, in the desktop project');

  test('a second browser profile, logged in, shows the same trips and the same added cost with no raw day on it', async ({ browser }) => {
    test.setTimeout(90_000);
    const bot: Bot = { posts: [], costs: null, edits: {}, enrich: {}, facts: new Map(), rawAsked: [] };

    // the first profile: the facts made from the phone's days, and a cost added for last Tuesday
    const one = await browser.newContext();
    const a = await open(one, bot, { facts: true });
    await expect(weeks(a).locator('.wk-step-label strong')).toHaveText('This week');
    await a.getByRole('button', { name: 'Add a cost' }).first().click();
    const sheet = a.getByRole('dialog', { name: 'Add a cost' });
    await sheet.getByLabel('Date').fill('2026-12-01');
    await sheet.getByRole('button', { name: 'Scale' }).click();
    await sheet.getByLabel('Dollars').fill('25');
    await sheet.getByLabel('Note').fill('CAT scale');
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(sheet).toBeHidden();
    const lastNet = await hero(a).innerText();
    await expect.poll(() => (bot.costs?.costs as { oneOffs?: { name: string }[] } | undefined)?.oneOffs?.map((o) => o.name), { timeout: 15_000 }).toEqual(['CAT scale']);
    await expect.poll(() => bot.facts.size, { timeout: 15_000 }).toBe(FACTS.length);
    await weeks(a).getByRole('button', { name: 'Newer week' }).click();
    await weeks(a).locator('.wk-ttile[data-trip="W1"]').click();
    await openTripSub(weeks(a).locator('.wk-trip[data-trip="W1"]'), 'time');
    const stopsA = await weeks(a).locator(STOPS).allInnerTexts();
    expect(stopsA).toHaveLength(2);
    // its copy when the bot had none, then the cost
    expect(bot.posts).toEqual(['costs 0', 'costs 1']);
    const postsA = bot.posts.length;
    await one.close();

    // the second profile: logged in, nothing on it
    const two = await browser.newContext();
    const b = await open(two, bot);
    await weeks(b).getByRole('button', { name: 'Older week' }).click();
    await expect(weeks(b).locator('.wk-step-label strong')).toHaveText('Last week');
    await expect(hero(b)).toHaveText(lastNet);
    await expect(weeks(b).locator('.wk-row[data-row="costs"]')).toContainText('−$25');
    await weeks(b).locator('.wk-row[data-row="costs"]').click();
    await expect(weeks(b).locator('.wk-costs-screen .ns-row', { hasText: 'Scale · CAT scale' }).last()).toContainText('$25.00');
    await weeks(b).getByRole('button', { name: 'Weeks', exact: true }).last().click();
    await expect(hero(b)).toHaveText(lastNet);
    await weeks(b).getByRole('button', { name: 'Newer week' }).click();
    await weeks(b).locator('.wk-ttile[data-trip="W1"]').click();
    await openTripSub(weeks(b).locator('.wk-trip[data-trip="W1"]'), 'time');
    // the pipeline starts a few seconds after the app opens and takes the bot's facts
    await expect(weeks(b).locator(STOPS)).toHaveCount(2, { timeout: 20_000 });
    expect(await weeks(b).locator(STOPS).allInnerTexts()).toEqual(stopsA);
    // The pipeline tries to cache the most recent 14 days. The bot returned 404 for every
    // such request, so recovered stops must come solely from the synced day facts.
    for (const path of bot.rawAsked) expect(FACTS.some(day => path === '/trip/day/' + day.date)).toBe(true);
    expect(await b.evaluate(() => new Promise<number>((resolve,reject) => {
      const open = indexedDB.open('ep-trip');
      open.onsuccess = () => {
        const count = open.result.transaction('days').objectStore('days').count();
        count.onsuccess = () => { resolve(count.result); open.result.close(); };
        count.onerror = () => reject(count.error);
      };
      open.onerror = () => reject(open.error);
    }))).toBe(0);
    expect(bot.posts.length).toBe(postsA); // the second profile sent nothing back
    await two.close();
  });
});
