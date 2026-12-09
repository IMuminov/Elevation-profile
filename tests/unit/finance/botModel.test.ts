import { describe, expect, it } from 'vitest';
import { botModel, parseBotDate, type BotState } from '../../../src/finance/botModel';
import { createMemoryApi } from '../../../src/finance/memory';
import { createDemoApi } from '../../../src/finance/demo';

// Sanitized fixtures from load-profit-bot (fixtures/state-*.json); expected NET values are the bot's own calcWeek output.
const FIXED: [string, number, number][] = [['Insurance', 350, 1], ['IFTA', 30, 0], ['ELD logbook', 30, 0], ['Prepass', 5, 0], ['Samsara', 5, 0],
  ['HOS monitoring', 25, 0], ['Trailer rental', 300, 1], ['Truck rental (leasing)', 1250, 1], ['Tablet rental', 15, 0]];
const openWeek: BotState = {
  settings: { mpg: 8.5, fuel: 4.3, share: 12, rate: 0.09, dep: 250, cap: 2500, paid: 500, fixed: FIXED },
  week: { days: 5, depositOn: true, loads: [
    { loadNo: 'T00000001', broker: 'SAMPLE BROKER', miles: 870, rate: 2400, from: '07097', to: '53154', pu: '12-06-2026 asap', del: '12-06-2026 18:30' },
    { loadNo: 'T00000002', broker: 'SAMPLE BROKER', miles: 410, rate: 1100, from: '53154', to: '46201', pu: '12-07-2026 08:00', del: '12-07-2026 17:00' },
  ] },
  history: [],
};
const pendingRate: BotState = {
  settings: { mpg: 8.5, fuel: 4.3, share: 12, rate: 0.09, dep: 250, cap: 2500, paid: 0, fixed: [['Insurance', 350, 1], ['Trailer rental', 300, 1], ['IFTA', 30, 0]] },
  week: { days: 7, depositOn: true, loads: [{ loadNo: 'T00000003', broker: 'SAMPLE BROKER', miles: 600, rate: null, from: '30301', to: '75201', pu: '12-08-2026 06:00', del: '12-08-2026 20:00' }] },
  history: [],
};
const closed: BotState = { ...pendingRate, week: { days: 7, depositOn: true, loads: [] }, history: [
  { date: '2026-11-15', loads: 3, miles: 2100, gross: 5200, net: 1210.55 },
  { date: '2026-11-22', loads: 2, miles: 1500, gross: 3900, net: 640.1 },
  { date: '2026-11-29', loads: 0, miles: 0, gross: 0, net: -680 },
] };
const api = (s: BotState, today = '2026-12-09') => createMemoryApi(async () => botModel(s, today));

describe('bot data -> Finance', () => {
  it('parses the bot date text', () => {
    expect(parseBotDate('12-06-2026 18:30')).toBe('2026-12-06');
    expect(parseBotDate('12-06-2026 asap')).toBe('2026-12-06');
    expect(parseBotDate('asap')).toBeNull();
    expect(parseBotDate('13-40-2026')).toBeNull();
  });
  it('open week matches the bot /week NET ($600.13) within a cent per load', async () => {
    const s = await api(openWeek).summary({ kind: 'week', anchor: '2026-12-08' });
    expect(s.totals.revenue_cents).toBe(350000);
    expect(Math.abs(s.totals.net_cents - 60013)).toBeLessThanOrEqual(2);
    expect(s.totals.deposits_cents).toBe(25000); // refundable deposit kept apart from expenses
    expect(s.totals.loads).toBe(2);
    expect(s.period.start).toBe('2026-12-06');
  });
  it('a rate-pending load shows as pending and adds no revenue (NET −$1,287.53 like the bot)', async () => {
    const a = api(pendingRate);
    const s = await a.summary({ kind: 'week' });
    expect(s.totals.rate_pending).toBe(1);
    expect(s.totals.revenue_cents).toBe(0);
    expect(Math.abs(s.totals.net_cents - -128753)).toBeLessThanOrEqual(1);
    const l = (await a.loads({ kind: 'week' })).items[0];
    expect(l?.pending).toEqual(['Rate pending']);
    expect(l?.fuel_basis).toBe('mileage');
  });
  it('closed weeks are summary-only: a past week shows its stored totals; a month lists them apart', async () => {
    const a = api(closed);
    const w = await a.summary({ kind: 'week', anchor: '2026-11-20' });
    expect(w.summary_only).toBe(true);
    expect(w.totals).toMatchObject({ revenue_cents: 390000, net_cents: 64010, loads: 2 });
    expect(w.period).toMatchObject({ start: '2026-11-16', end: '2026-11-22', prev_anchor: '2026-11-15', next_anchor: '2026-11-23' });
    const m = await a.summary({ kind: 'month', anchor: '2026-11-10' });
    expect(m.legacy.weeks.map((x) => x.label)).toEqual(['2026-11-15', '2026-11-22', '2026-11-29']);
    expect(m.totals.revenue_cents).toBe(0); // itemized totals never include summary-only weeks
    const open = await a.period({ kind: 'week' });
    expect(open.start).toBe('2026-11-30'); // the open week starts the day after the last close
  });
  it('bot data is read-only; the sample preview accepts writes in memory', async () => {
    const ro = createMemoryApi(async () => botModel(openWeek, '2026-12-09'), { readOnly: 'read only' });
    await ro.summary({ kind: 'week' });
    await expect(ro.createExpense({ category: 'toll', amount_cents: 100, status: 'actual', posting_date: '2026-12-09' })).rejects.toThrow('read only');
    const demo = createDemoApi('2026-12-09');
    const before = (await demo.summary({ kind: 'week' })).totals.expenses_cents;
    await demo.createExpense({ category: 'toll', amount_cents: 1000, status: 'actual', posting_date: '2026-12-09' });
    expect((await demo.summary({ kind: 'week' })).totals.expenses_cents).toBe(before + 1000);
  });
  it('an empty or missing bot state is an empty open week, not an error', async () => {
    const s = await api({}).summary({ kind: 'week' });
    expect(s.totals).toMatchObject({ revenue_cents: 0, loads: 0 });
    const n = await createMemoryApi(async () => botModel(null, '2026-12-09')).summary({ kind: 'month' });
    expect(n.totals.loads).toBe(0);
  });
});
