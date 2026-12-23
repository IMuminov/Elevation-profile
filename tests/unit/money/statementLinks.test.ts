// Made-up statements and loads (test data, not real): a statement line printed under another number than the app's load.
import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { parseSettlements, type Settlement } from '../../../src/money/settlement';
import { linkStatementLoads } from '../../../src/money/statementLinks';
import { applySettledLoads, settledLookup } from '../../../src/money/settled';
import { defaultCosts } from '../../../src/money/costs';
import { ledgerInputs, weekMoney } from '../../../src/money/ledger';
import { reconcile } from '../../../src/money/reconcile';

const us = (iso: string): string => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`;
const load = (id: string, loadNo: string | null, rate: number | null, pick: string): Load => ({
  id, loadNo, rate, broker: null, weight: null, equipment: null, commodity: null,
  miles: { deadhead: 10, loaded: 500, total: 510 }, pickup: { when: `${us(pick)} 08:00`, address: null, zip: null, city: 'Town A', state: 'AA' }, delivery: { when: `${us(pick)} 20:00`, address: null, zip: null, city: 'TownB', state: 'BB' },
});
const line = (loadNo: string, grossUsd: number, pickupDate: string): Record<string, unknown> => ({ loadNo, from: 'TownA, AA', to: 'Townb, BB', pickupDate, grossUsd, emptyMiles: 0, paidUsd: grossUsd * 0.88 });
const statement = (id: string, start: string, end: string, lines: Record<string, unknown>[]): Settlement => parseSettlements([{
  id, statementDate: end, periodStart: start, periodEnd: end, checkDate: end, tariffPercent: 88,
  earningsUsd: lines.reduce((a, l) => a + (l.paidUsd as number), 0), deductionsUsd: 0, netPayUsd: lines.reduce((a, l) => a + (l.paidUsd as number), 0),
  loads: lines, deductions: [], fuel: [], tolls: [],
}])[0]!;

describe('linkStatementLoads', () => {
  const s = statement('ST-9', '2030-03-04', '2030-03-10', [line('K1', 1000, '2030-03-04'), line('XX999', 3000, '2030-03-06')]);
  const loads = [load('a', 'K1', 1000, '2030-03-04'), load('b', 'QQ111', 3000, '2030-03-07')];

  it('ties a line printed under another number to the one app load with the same pay', () => {
    const [t] = linkStatementLoads([s], loads);
    expect(t!.loads.map((l) => [l.loadNo, l.printedLoadNo])).toEqual([['K1', undefined], ['QQ111', 'XX999']]);
  });
  it('the settled week counts that load once', () => {
    const linked = linkStatementLoads([s], loads);
    const applied = applySettledLoads(loads, linked);
    const w = weekMoney('2030-03-04', applied, ledgerInputs(() => null, defaultCosts(), settledLookup(linked, applied)), '2030-03-20');
    expect(w.grossUsd).toBe(4000);
    // without the link the app's load is counted on top of the statement's line
    const raw = applySettledLoads(loads, [s]);
    expect(weekMoney('2030-03-04', raw, ledgerInputs(() => null, defaultCosts(), settledLookup([s], raw)), '2030-03-20').grossUsd).toBe(7000);
    const r = reconcile(linked[0]!, applied, [], defaultCosts(), applied);
    expect(r.extra).toEqual([]);
    expect(r.loads.every((c) => c.load !== null)).toBe(true);
  });
  it('leaves it alone when it is not sure', () => {
    // two app loads with that pay
    expect(linkStatementLoads([s], [...loads, load('c', 'QQ222', 3000, '2030-03-08')])[0]!.loads[1]!.loadNo).toBe('XX999');
    // two open lines with that pay
    const two = statement('ST-8', '2030-03-04', '2030-03-10', [line('XX1', 3000, '2030-03-06'), line('XX2', 3000, '2030-03-08')]);
    expect(linkStatementLoads([two], loads)[0]!.loads.map((l) => l.loadNo)).toEqual(['XX1', 'XX2']);
    // another pay, or a load weeks away
    expect(linkStatementLoads([s], [loads[0]!, load('b', 'QQ111', 2500, '2030-03-07')])[0]!.loads[1]!.loadNo).toBe('XX999');
    expect(linkStatementLoads([s], [loads[0]!, load('b', 'QQ111', 3000, '2030-04-20')])[0]!.loads[1]!.loadNo).toBe('XX999');
    // a load another statement lists is that statement's
    const other = statement('ST-7', '2030-02-25', '2030-03-03', [line('QQ111', 3000, '2030-02-26')]);
    expect(linkStatementLoads([s, other], loads)[0]!.loads[1]!.loadNo).toBe('XX999');
  });
  it('wants both cities and the pickup date to agree', () => {
    const not = (l: Load): void => expect(linkStatementLoads([s], [loads[0]!, l])[0]!.loads[1]!.loadNo).toBe('XX999');
    const b = loads[1]!;
    not({ ...b, pickup: { ...b.pickup!, city: 'Elsewhere' } });
    not({ ...b, delivery: { ...b.delivery!, state: 'CC' } });
    // the way back, between the same two towns
    not({ ...b, pickup: b.delivery, delivery: b.pickup });
    // booked for the week after the line's pickup, same towns and pay
    not(load('b', 'QQ111', 3000, '2030-03-11'));
    not({ ...b, pickup: { ...b.pickup!, when: null } });
  });
  it('a load is tied to one statement only', () => {
    const next = statement('ST-10', '2030-03-11', '2030-03-17', [line('YY5', 3000, '2030-03-09')]);
    const out = linkStatementLoads([next, s], loads);
    expect(out.flatMap((x) => x.loads).filter((l) => l.loadNo === 'QQ111')).toHaveLength(1);
    // the statement of the load's own week takes it, not the next week's
    expect(out[1]!.loads[1]!.loadNo).toBe('QQ111');
    expect(out[0]!.loads[0]!.loadNo).toBe('YY5');
  });
  it('reads printedLoadNo from the bot', () => {
    const [p] = parseSettlements([{ ...s, loads: [{ ...line('QQ111', 3000, '2030-03-06'), printedLoadNo: 'XX999' }] }]);
    expect(p!.loads[0]!.printedLoadNo).toBe('XX999');
  });
});
