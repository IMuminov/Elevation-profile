import { describe, expect, it } from 'vitest';
import type { WeekEntry } from '../../../src/finance-page/model';
import type { Load } from '../../../src/loads/api';
import type { LoadMoney, WeekMoney } from '../../../src/money/ledger';
import type { Reconciliation } from '../../../src/money/reconcile';
import { needsAttention, statementDiffCount } from '../../../src/today/attention';

const stop = (city: string) => ({ when: null, address: `${city}, TX`, zip: null, city, state: 'TX' });
const load = (id: string, rate: number | null): Load => ({
  id, loadNo: id, broker: null, pickup: stop('Dallas'), delivery: stop('Austin'), miles: { deadhead: null, loaded: 200, total: 200 },
  rate, weight: null, equipment: null, commodity: null,
});
const money = (id: string, net: number | null): LoadMoney => ({ loadId: id, grossUsd: 1000, cutUsd: 120, fuelUsd: net === null ? null : 100, fuelSource: null, fuelGal: null, defUsd: null, tollsUsd: 0, netUsd: net, loadedMiles: 200, settlementId: null });
const week = (key: string, rows: Array<[Load, number | null]>): WeekEntry => ({ key, loads: rows.map(([l]) => l), money: { loads: rows.map(([l, n]) => money(l.id, n)) } as WeekMoney });

describe('needsAttention', () => {
  it('lists no-rate first, then waiting for fuel, then statements; settled loads are left out', () => {
    const w = week('2026-12-07', [[load('a', 900), 700], [load('b', 900), null], [load('c', null), null]]);
    const items = needsAttention([w], new Map([['2026-12-07', 2]]));
    expect(items.map((i) => i.kind)).toEqual(['no-rate', 'fuel-pending', 'statement']);
    expect(items[0]!.loadId).toBe('c');
    expect(items[2]!.detail).toContain('2 differences');
  });
  it('looks at the newest four weeks only and caps the list', () => {
    const weeks = ['12-07', '11-30', '11-23', '11-16', '11-09'].map((d) => week(`2026-${d}`, [[load(`x${d}`, null), null]]));
    expect(needsAttention(weeks).map((i) => i.weekKey)).not.toContain('2026-11-09');
    const many = week('2026-12-07', Array.from({ length: 12 }, (_, i): [Load, number | null] => [load(`m${i}`, null), null]));
    expect(needsAttention([many])).toHaveLength(8);
  });
  it('is empty when everything is in order', () => {
    expect(needsAttention([week('2026-12-07', [[load('a', 900), 700]])])).toEqual([]);
  });
});

describe('statementDiffCount', () => {
  const rec = (o: Partial<Reconciliation>): Reconciliation => ({ loads: [], extra: [], fuel: { billedUsd: 0, billedGal: 0, appUsd: 0, appGal: 0, missing: [], priceDiffs: [] }, tollsUsd: 0, appTollsUsd: 0, cutPercent: { statement: 12, app: 12 }, otherDeductionsUsd: 0, ...o });
  it('counts differing gross, other week, missing loads, fuel and prices', () => {
    const l = (o: object) => ({ statement: {}, load: load('a', 1), grossDiffUsd: 0, appWeek: null, sameWeek: true, tollsUsd: 0, ...o }) as Reconciliation['loads'][number];
    const r = rec({ loads: [l({}), l({ grossDiffUsd: 50 }), l({ sameWeek: false }), l({ load: null })], extra: [load('z', 1)] });
    expect(statementDiffCount(r)).toBe(4);
    expect(statementDiffCount(rec({}))).toBe(0);
  });
});
