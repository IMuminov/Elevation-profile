import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

const BOT = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
test.skip(({ isMobile }) => !isMobile, 'phone forms: checked on the phone project');

const d = new Date();
const TODAY = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${d.getFullYear()}`;
const stop = (when: string, city: string) => ({ when, address: `${city}, TX`, zip: null, city, state: 'TX' });
const LOAD = { id: 'LD-made-up-1', loadNo: 'MADE-1', broker: 'Made-up Freight', pickup: stop(TODAY, 'Springfield'), delivery: stop(TODAY, 'Shelbyville'), miles: { deadhead: 0, loaded: 300, total: 300 }, rate: 1500, weight: null, equipment: null, commodity: null };
const NEW_LOAD = { ...LOAD, id: 'LD-made-up-2', loadNo: 'MADE-2', pickup: stop(TODAY, 'Madeupville'), delivery: stop(TODAY, 'Otherton') };

interface Posts { list: { url: string; body: unknown }[] }
async function boot(page: Page, opts: { status?: () => number; loads?: () => unknown[] } = {}): Promise<Posts> {
  const posts: Posts = { list: [] };
  await page.addInitScript(() => { localStorage.setItem('ep:loads-auth', JSON.stringify({ kind: 'dev', value: 'made-up-test-token' })); });
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route(`${BOT}/**`, (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (req.method() === 'POST') {
      posts.list.push({ url: req.url().replace(BOT, ''), body: req.postDataJSON() as unknown });
      const s = opts.status?.() ?? 200;
      return r.fulfill({ status: s, contentType: 'application/json', headers: cors, body: JSON.stringify(s < 300 ? { ok: true } : { message: 'Try later.' }) });
    }
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: opts.loads?.() ?? [LOAD], fuelups: [] }) });
  });
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  return posts;
}
const sheet = (page: Page) => page.getByRole('dialog');
const today = (page: Page) => page.locator('.ns-page[data-page="today"]');

test('add a load by typing its text; the list shows it after the re-read', async ({ page }) => {
  let added = false;
  const posts = await boot(page, { loads: () => (added ? [LOAD, NEW_LOAD] : [LOAD]) });
  await page.goto('/?tab=weeks');
  await page.getByRole('button', { name: 'Add a load' }).click();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByLabel('Paste the load here').fill('Made-up load text: Madeupville to Otherton, 300 mi');
  await sheet(page).getByLabel('Rate in dollars').fill('2150');
  await page.screenshot({ path: 'tests/e2e/shots/entry-load-sheet.png' });
  const req = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/loads/text'));
  added = true;
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  expect(((await req).postDataJSON()) as unknown).toEqual({ clientId: expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/) as unknown, text: 'Made-up load text: Madeupville to Otherton, 300 mi', rate: 2150 });
  await expect(page.locator('.ns-page[data-page="weeks"]')).toContainText('Madeupville', { timeout: 15_000 });
  expect(posts.list).toHaveLength(1);
});

test('Picked up on Today: one tap saves the time now, and Undo takes it back', async ({ page }) => {
  const posts = await boot(page, { status: () => 503 });
  await page.goto('/?tab=today');
  await today(page).getByRole('button', { name: /📦 Picked up/ }).click();
  await expect(page.getByText('Picked up saved')).toBeVisible();
  await expect.poll(() => posts.list.length).toBeGreaterThan(0);
  const first = posts.list[0]!;
  expect(first.url).toBe('/loads/LD-made-up-1/stamp');
  expect(first.body).toEqual({ kind: 'pickedUp', at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/) as unknown });
  await expect(today(page).locator('.sync-chip')).toContainText('1 not sent yet');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(today(page).locator('.sync-chip')).toBeHidden();
});

test('Undo after the bot has the time sends a clear', async ({ page }) => {
  const posts = await boot(page);
  await page.goto('/?tab=today');
  await today(page).getByRole('button', { name: /📦 Picked up/ }).click();
  await expect.poll(() => posts.list.length).toBe(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => posts.list.length).toBe(2);
  expect(posts.list[1]!.body).toEqual({ kind: 'pickedUp', at: null });
});

test('Other time opens a sheet with a date and a time', async ({ page }) => {
  const posts = await boot(page);
  await page.goto('/?tab=today');
  await today(page).getByRole('button', { name: /Picked up at another time/ }).click();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByLabel('Time').fill('00:01');
  await page.screenshot({ path: 'tests/e2e/shots/entry-stamp-sheet.png' });
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => posts.list.length).toBe(1);
  expect((posts.list[0]!.body as { kind: string }).kind).toBe('pickedUp');
});

test('rate and delete are on the trip screen; delete asks first', async ({ page }) => {
  const posts = await boot(page);
  await page.goto(`/?tab=weeks&trip=${encodeURIComponent(LOAD.id)}`);
  await page.getByRole('button', { name: /^Rate/ }).click();
  await sheet(page).getByLabel(/Rate for the whole load/).fill('1,800');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => posts.list.length).toBeGreaterThan(0);
  expect(posts.list[0]).toEqual({ url: '/loads/LD-made-up-1/rate', body: { rate: 1800 } });
  await page.getByRole('button', { name: 'Delete load' }).click();
  await expect(sheet(page)).toContainText('Springfield, TX → Shelbyville, TX will be deleted');
  expect(posts.list.filter((p) => p.url.endsWith('/delete'))).toHaveLength(0);
  const req = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/loads/LD-made-up-1/delete'));
  await sheet(page).getByRole('button', { name: 'Delete load' }).click();
  await req;
});

test('text shared from another app opens the Add a load sheet with it', async ({ page }) => {
  await page.addInitScript(() => {
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage(text: string) {
        const m = JSON.parse(text) as { id: number; method: string };
        const result = m.method === 'app.info' ? { versionCode: 1, versionName: '0.0.1', bridge: 1, methods: ['app.info', 'app.ready'] } : {};
        setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, ok: true, result }) }), 0);
      },
    };
    (window as unknown as { ElevationNative: typeof port }).ElevationNative = port;
  });
  await boot(page);
  await page.goto('/?tab=settings');
  await page.waitForFunction(() => Boolean((window as unknown as { ElevationNative?: unknown }).ElevationNative));
  await page.evaluate(() => {
    const p = (window as unknown as { ElevationNative: { onmessage: (e: { data: unknown }) => void } }).ElevationNative;
    p.onmessage({ data: JSON.stringify({ event: 'share.text', data: { text: 'Shared made-up load text' } }) });
  });
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByLabel('Paste the load here')).toHaveValue('Shared made-up load text');
});
