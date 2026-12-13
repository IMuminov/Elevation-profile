// Part 13: the audit of the work model. On the fixture every invariant holds; a model broken by hand fails the right
// check; the report's text holds no dollar amount, load number, broker or place. Everything is made up.
import { describe, expect, it } from 'vitest';
import { defaultCosts } from '../../../src/money/costs';
import { auditWork } from '../../../src/work/audit';
import { auditText } from '../../../src/work/auditText';
import { buildWork, type WorkInput } from '../../../src/work/model';
import type { WorkModel } from '../../../src/work/types';
import { FIXTURE, FIXTURE_FACTS, FIXTURE_PLACES } from './helpers';

const input = (over: Partial<WorkInput> = {}): WorkInput => ({
  loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: [], enrich: {},
  stops: FIXTURE.stops, now: FIXTURE.now, ...over,
});
const failures = (m: WorkModel, now = FIXTURE.now): Record<string, string[]> =>
  Object.fromEntries(auditWork(m, now).checks.map((c) => [c.id, c.failures]));

describe('the audit (Part 13)', () => {
  const costs = { ...defaultCosts(), maintPerMile: 0.05, fixedWeekly: { truckPayment: 700, insurance: 140, permits: 0, iftaFee: 0, other: 0 } };
  const runs: [string, WorkModel][] = [
    ['plain', buildWork(input())],
    ['with costs', buildWork(input({ costs }))],
    ['with the facts', buildWork(input({ stops: undefined, facts: FIXTURE_FACTS, places: FIXTURE_PLACES }))],
  ];

  it.each(runs)('every invariant holds on the fixture (%s)', (_, m) => {
    const r = auditWork(m, FIXTURE.now);
    expect(r.checks.map((c) => c.id)).toEqual(['I1', 'I2', 'I3', 'I4', 'I8']);
    for (const c of r.checks) expect(c.failures, c.id).toEqual([]);
    expect(r.checks.every((c) => c.checked > 0)).toBe(true);
    expect(r.trips).toHaveLength(m.trips.length);
    expect(r.weeks.map((w) => w.key)).toEqual(m.weeks.map((w) => w.key));
  });

  it('a hole between two spans fails I1, a slice short of its interval fails I2', () => {
    const m = buildWork(input());
    const t = m.trips.find((x) => x.phases.length === 3 && x.phases[2]!.endTs !== null)!;
    const holed: WorkModel = { ...m, trips: m.trips.map((x) => x === t ? { ...x, phases: x.phases.slice(0, 2) } : x) };
    expect(failures(holed).I1!.join()).toMatch(/hole of \d+ min/);
    const k = m.intervals.find((x) => x.slices.length > 1)!;
    const short: WorkModel = { ...m, intervals: m.intervals.map((x) => x === k ? { ...x, slices: x.slices.slice(1) } : x) };
    expect(failures(short).I2!.length).toBe(2);
  });

  it('a trip in two weeks fails I3; a week net off by a dollar fails I8', () => {
    const m = buildWork(input({ costs }));
    const [a, b] = [m.weeks[0]!, m.weeks[1]!];
    const twice: WorkModel = { ...m, weeks: m.weeks.map((w) => w === b ? { ...w, trips: [...w.trips, a.trips[0]!] } : w) };
    expect(failures(twice).I3!.join()).toMatch(/T\d+ is in 2 weeks/);
    const w = m.weeks.find((x) => x.work)!;
    const off: WorkModel = { ...m, weeks: m.weeks.map((x) => x === w ? { ...x, money: { ...x.money, netUsd: x.money.netUsd! + 1 } } : x) };
    expect(failures(off).I8).toHaveLength(1);
  });

  it('the text holds no dollar amount, load number, broker or place', () => {
    const [, m] = runs[1]!;
    const text = auditText(auditWork(m, FIXTURE.now), '2026-12-13 12:00 UTC');
    expect(text).toContain('I1 Trips and gaps tile the time: ok');
    expect(text).toContain('## Weeks: miles cross-check');
    expect(text).not.toMatch(/\$/);
    for (const l of FIXTURE.loads) expect(text).not.toContain(l.loadNo);
    expect(text).not.toMatch(/Example|Springfield|NJ\b/);
    // no figure with cents (money) anywhere: shares and percentages have at most one decimal
    expect(text).not.toMatch(/\d\.\d{2}(?!\d* %)/);
  });
});
