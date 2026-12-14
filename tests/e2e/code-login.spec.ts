import { expect, test, type Page } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork, weeksPage } from './helpers';

const API = 'https://load-board-bot.imuminov1-618.workers.dev/api';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type' };
const TOKEN = 'T'.repeat(43);
const LOAD = {
  id: 'MADEUP1', loadNo: 'MADEUP1', broker: 'TEST BROKER (made up)', rate: 2000, weight: null, equipment: null, commodity: null, text: 'made up',
  addedAt: '2026-12-08T15:00:00Z', updatedAt: '2026-12-08T15:00:00Z',
  pickup: { when: '12-08-2026 08:00', address: '1 TEST ST JERSEY CITY, NJ 07097', zip: '07097' },
  delivery: { when: '12-10-2026 18:00', address: '2 TEST AVE OAK CREEK, WI 53154', zip: '53154' },
  miles: { deadhead: 0, loaded: 870, total: 870 },
};

async function boot(page: Page): Promise<{ loadsAuth: string[]; claims: unknown[] }> {
  const seen = { loadsAuth: [] as string[], claims: [] as unknown[] };
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '404' }));
  await page.route(`${API}/**`, (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (path.endsWith('/bot')) return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ username: 'my_loads_bot' }) });
    if (path.endsWith('/device/claim')) {
      const body = JSON.parse(req.postData() ?? '{}') as { code?: string };
      seen.claims.push(body);
      return body.code === '12345678'
        ? r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ token: TOKEN, name: 'Browser' }) })
        : r.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: JSON.stringify({ error: 'code', message: 'That code is not right.' }) });
    }
    const auth = req.headers()['authorization'] ?? '';
    seen.loadsAuth.push(auth);
    if (auth !== `dev ${TOKEN}`) return r.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: JSON.stringify({ message: 'Log in again.' }) });
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ loads: [LOAD] }) });
  });
  await page.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?tab=weeks');
  return seen;
}

test('a wrong code shows the bot message under the field and keeps focus', async ({ page }) => {
  await boot(page);
  const p = weeksPage(page);
  const field = p.getByLabel('Code from the bot');
  const submit = p.getByRole('button', { name: 'Log in', exact: true });
  await expect(submit).toBeDisabled();
  await field.fill('1111 2222');
  await expect(field).toHaveValue('1111 2222');
  await submit.click();
  await expect(p.getByText('That code is not right.')).toBeVisible();
  await expect(field).toBeFocused();
});

test('the right code logs in: loads appear and the header is "dev <token>"', async ({ page }) => {
  const seen = await boot(page);
  const p = weeksPage(page);
  await p.getByLabel('Code from the bot').pressSequentially('12345678');
  await expect(p.getByLabel('Code from the bot')).toHaveValue('1234 5678');
  expect((await p.getByRole('button', { name: 'Log in', exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await p.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(p.getByLabel('Code from the bot')).toHaveCount(0);
  await expect.poll(() => seen.loadsAuth.at(-1)).toBe(`dev ${TOKEN}`);
  expect(seen.claims[0]).toMatchObject({ code: '12345678' });
});
