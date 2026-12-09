import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { mockGeocodeAndRoute, mockMapNetwork } from './helpers';

const period = (kind: 'week' | 'month') => kind === 'month'
  ? { kind, anchor: '2026-12-09', start: '2026-12-01', end: '2026-12-31', week_id: null, status: null, today: '2026-12-09', prev_anchor: '2026-11-30', next_anchor: '2027-01-01', timezone: 'America/New_York' }
  : { kind, anchor: '2026-12-09', start: '2026-12-06', end: null, week_id: 'wk:init', status: 'open', today: '2026-12-09', prev_anchor: '2026-12-05', next_anchor: null, timezone: 'America/New_York' };
const load = (id: string, ref: string, rate: number | null) => ({
  id, week_id: 'wk:init', load_ref: ref, broker: 'MADE-UP FREIGHT', pu_zip: '07097', del_zip: '53154', delivery_date: '2026-12-06', rate_cents: rate,
  status: rate == null ? 'rate_pending' : 'booked', miles: 870, loaded_miles: 870, deadhead_miles: 0, revision: 1,
  revenue_cents: rate ?? 0, costs_cents: 60000, net_cents: (rate ?? 0) - 60000, pending: rate == null ? ['Rate pending'] : [], fuel_basis: 'mileage',
  week: { id: 'wk:init', start_date: '2026-12-06', end_date: null, status: 'open' },
});
const entry = (id: string, cat: string, cents: number, extra: Record<string, unknown> = {}) => ({
  id, week_id: 'wk:init', load_id: null, category: cat, amount_cents: cents, posting_date: '2026-12-06', description: cat, status: 'estimated',
  supersedes_id: null, source: 'system:settings', counted: true, why: null, derived: true, ...extra,
});

interface Mock { expenses: number; summaryFail: boolean; hits: string[] }
async function mockFinance(page: Page): Promise<Mock> {
  const m: Mock = { expenses: 0, summaryFail: false, hits: [] };
  const json = (r: Route, body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'cache-control': 'no-store' } });
  await page.route('**/api/finance/**', async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^.*\/api\/finance\//, '');
    m.hits.push(`${r.request().method()} ${path}`);
    const kind = (url.searchParams.get('kind') ?? 'week') as 'week' | 'month';
    if (path === 'meta') return json(r, { categories: [], create_categories: [], timezone: 'America/New_York', defaults: { fuel_price: 4.3, fallback_mpg: 7.75 } });
    if (path === 'summary') {
      if (m.summaryFail) return json(r, { error: 'server_error', message: 'Something went wrong' }, 500);
      const exp = 120000 + m.expenses * 4200;
      return json(r, {
        period: period(kind), generated_at: 'x',
        totals: { revenue_cents: 240000, expenses_cents: exp, deposits_cents: 25000, net_cents: 240000 - exp - 25000, estimated_cents: 120000, actual_cents: m.expenses * 4200, loads: 2, rate_pending: 1, miles: 1370 },
        by_category: { freight_revenue: 240000, fuel: 60000, truck_mileage: 60000 },
        legacy: { excluded_from_totals: true, weeks: kind === 'month' ? [{ id: 'l1', end_date: '2026-12-01', label: '2026-12-01', loads: 3, miles: 2100, gross_cents: 520000, net_cents: 121055 }] : [] },
      });
    }
    if (path === 'loads') return json(r, { period: period(kind), total: 2, next_cursor: null, items: [load('ld:1', 'A1', 240000), load('ld:2', 'B2', null)] });
    if (path === 'transactions') return json(r, { period: period(kind), total: 2, next_cursor: null, items: [entry('e1', 'fuel', 60000), entry('e2', 'toll', 2000, { counted: false, why: 'replaced by a later entry', status: 'estimated' })] });
    if (path === 'loads/ld%3A2' || path === 'loads/ld:2') {
      return json(r, { load: { ...load('ld:2', 'B2', null), pu_when: null, del_when: null, miles_source: 'broker' }, summary: load('ld:2', 'B2', null), entries: [entry('e1', 'fuel', 60000, { load_id: 'ld:2' })], fuel_estimates: [], history: [{ id: 1, entity: 'load', entity_id: 'ld:2', revision: 1, action: 'create', after: {}, actor: 'telegram', at: '2026-12-06T10:00:00Z' }] });
    }
    if (path === 'expenses' && r.request().method() === 'POST') { m.expenses++; return json(r, { entry: entry('e9', 'toll', 4200, { source: 'manual' }), duplicate: false }, 201); }
    return json(r, { error: 'not_found', message: 'no' }, 404);
  });
  return m;
}

async function boot(page: Page) {
  await mockMapNetwork(page);
  await mockGeocodeAndRoute(page);
  await page.goto('/?debug');
  await page.waitForFunction(() => document.documentElement.dataset.mapReady === '1');
}

test('Finance opens from the app and shows totals, loads, detail and add-expense', async ({ page }) => {
  const m = await mockFinance(page);
  await boot(page);
  await page.getByRole('button', { name: 'Finance' }).click();
  const fin = page.locator('.fin-page');
  await expect(fin).toBeVisible();
  await expect(fin.locator('.fin-total-revenue .fin-total-value')).toHaveText('$2,400.00');
  await expect(fin.locator('.fin-total-expenses')).toContainText('$1,200.00');
  await expect(fin.locator('.fin-total-net')).toContainText('Net after deductions');
  await expect(fin.getByText('Rate pending').first()).toBeVisible();
  await expect(fin.locator('.fin-refresh').first()).toContainText('Updated');
  await expect(fin.getByRole('link', { name: 'Export CSV' })).toHaveAttribute('href', /export\.csv\?kind=week/);

  // a total opens the records behind it
  await fin.locator('.fin-total-expenses').click();
  await expect(fin.getByRole('tab', { name: 'Transactions' })).toHaveAttribute('aria-selected', 'true');
  await expect(fin.getByText('Not counted: replaced by a later entry')).toBeVisible();
  expect(m.hits.some((h) => h.includes('transactions'))).toBe(true);

  // add a week-level expense: totals refresh without leaving the page
  await fin.getByRole('button', { name: 'Add expense' }).click();
  const dlg = page.locator('dialog.fin-dialog');
  await dlg.getByLabel('Category').selectOption('toll');
  await dlg.getByLabel('Amount (US $)').fill('42');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(fin.locator('.fin-total-expenses')).toContainText('$1,242.00');

  // load detail
  await fin.getByRole('tab', { name: 'Loads' }).click();
  await fin.getByRole('button', { name: /Load B2/ }).click();
  await expect(fin.getByRole('heading', { name: /Load B2/ })).toBeVisible();
  await expect(fin.getByText('Fuel is a mileage estimate')).toBeVisible();
  await expect(fin.getByRole('button', { name: 'Route this load' })).toBeVisible();
  await expect(fin.getByRole('button', { name: 'Use current route' })).toBeDisabled(); // no route open
  await fin.getByRole('button', { name: '← Back' }).click();

  // month view groups by posting date and shows legacy summaries apart from the totals
  await fin.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(fin.locator('.fin-period')).toHaveText('December 2026');
  await expect(fin.getByText('Legacy summaries (not in the totals above)')).toBeVisible();

  // closing keeps the map underneath
  await fin.getByRole('button', { name: '← Map' }).click();
  await expect(fin).toBeHidden();
  await expect(page.locator('#map')).toBeVisible();
});

test('a failed refresh keeps the last results and offers retry', async ({ page }) => {
  const m = await mockFinance(page);
  await boot(page);
  await page.getByRole('button', { name: 'Finance' }).click();
  const fin = page.locator('.fin-page');
  await expect(fin.locator('.fin-total-revenue .fin-total-value')).toHaveText('$2,400.00');
  m.summaryFail = true;
  await fin.getByRole('button', { name: 'Refresh' }).click();
  await expect(fin.getByRole('alert')).toContainText('Showing the last update');
  await expect(fin.locator('.fin-total-revenue .fin-total-value')).toHaveText('$2,400.00');
  m.summaryFail = false;
  await fin.getByRole('button', { name: 'Retry' }).click();
  await expect(fin.getByRole('alert')).toHaveCount(0);
});

test('on the public site (no Finance API) Finance opens a labelled sample preview, with no browser prompt', async ({ page }) => {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' }));
  await boot(page);
  let dialogs = 0;
  page.on('dialog', (d) => { dialogs++; void d.dismiss(); });
  await page.getByRole('button', { name: 'Finance' }).click();
  const fin = page.locator('.fin-page');
  await expect(fin).toBeVisible();
  await expect(fin.getByText('Preview with sample data')).toBeVisible();
  await expect(fin.locator('.fin-total-revenue .fin-total-value')).toHaveText(/\$\d/);
  await expect(fin.getByText('Rate pending').first()).toBeVisible();
  // the sample page works end to end: add an expense, open a load
  const before = await fin.locator('.fin-total-expenses .fin-total-value').textContent();
  await fin.getByRole('button', { name: 'Add expense' }).click();
  const dlg = page.locator('dialog.fin-dialog');
  await dlg.getByLabel('Category').selectOption('toll');
  await dlg.getByLabel('Amount (US $)').fill('10');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(fin.locator('.fin-total-expenses .fin-total-value')).not.toHaveText(before ?? '');
  await fin.getByRole('button', { name: /Load S-1052/ }).click();
  await expect(fin.getByRole('heading', { name: /Load S-1052/ })).toBeVisible();
  await fin.getByRole('button', { name: '← Back' }).click();
  await fin.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(fin.locator('.fin-total-revenue .fin-total-value')).toHaveText(/\$\d/);
  expect(dialogs).toBe(0);
});

test('with a saved owner address the public site opens it instead', async ({ page, context }) => {
  await page.route('**/api/finance/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' }));
  await context.route('https://finance.example.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'owner site' }));
  await page.addInitScript(() => localStorage.setItem('ep:finance-url', 'https://finance.example.com'));
  await boot(page);
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Finance' }).click();
  expect((await popup).url()).toContain('finance.example.com');
  await expect(page.locator('.fin-page')).toHaveCount(0);
});

test('layout and accessibility on iPad landscape, portrait and phone', async ({ page }) => {
  await mockFinance(page);
  await boot(page);
  await page.getByRole('button', { name: 'Finance' }).click();
  const fin = page.locator('.fin-page');
  await expect(fin.locator('.fin-total-revenue')).toBeVisible();
  for (const [w, h, name] of [[1180, 820, 'ipad-landscape'], [820, 1180, 'ipad-portrait'], [390, 844, 'phone']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect(fin.locator('.fin-total-net')).toBeVisible();
    // touch targets >= 44px
    const small = await fin.locator('button:visible, a.fin-btn:visible, select:visible, input:visible').evaluateAll((els) =>
      els.filter((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5; }).map((e) => (e.textContent || e.getAttribute('aria-label') || e.tagName).slice(0, 30)));
    expect(small, `${name} small targets`).toEqual([]);
    await page.screenshot({ path: `test-results/finance-${name}.png` });
  }
  const light = await new AxeBuilder({ page }).include('.fin-page').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(light.violations.map((v) => `light ${v.id}: ${v.nodes[0]?.html.slice(0, 80)}`)).toEqual([]);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.screenshot({ path: 'test-results/finance-ipad-dark.png' });
  const res = await new AxeBuilder({ page }).include('.fin-page').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(res.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 80)}`)).toEqual([]);
});
