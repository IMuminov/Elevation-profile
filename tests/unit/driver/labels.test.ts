// Tightness labels, on a made-up scale.
import { describe, expect, it } from 'vitest';
import { bandOf, createBandStore, validateBands } from '../../../src/driver/bands';
import { labelLoad, targetOf, weekBandCounts, type LabelInput } from '../../../src/driver/loadBand';
import { DRIVER } from '../../../src/config';
import { M_PER_MI } from '../../../src/util/units';
import { H, LIMITS, load, loadStop, T0, trip } from './kit';

const input = (over: Partial<LabelInput> = {}): LabelInput => ({ trip: trip(), usualServiceS: null, drivenM: null, now: T0, ...over });
const at = (ts: number) => ({ ts, src: 'gps' as const });

describe('bands', () => {
  it('puts each border on the right side', () => {
    const want: [number, string][] = [[10.9, 'impossible'], [11, 'veryTight'], [13, 'veryTight'], [13.1, 'tight'], [16, 'tight'],
      [16.1, 'normal'], [40.9, 'normal'], [41, 'relaxed'], [56.9, 'relaxed'], [57, 'open']];
    for (const [h, band] of want) expect(bandOf(h, LIMITS), String(h)).toBe(band);
    expect(bandOf((6.5 / 500) * 1000, LIMITS)).toBe('veryTight');
  });

  it('accepts only five rising numbers', () => {
    expect(validateBands(LIMITS)).toEqual({ ok: true, limits: LIMITS });
    expect(validateBands({ ...LIMITS, tight: 13 }).ok).toBe(false);
    expect(validateBands({ ...LIMITS, floor: 0 }).ok).toBe(false);
    expect(validateBands({ floor: 1 }).ok).toBe(false);
    expect(validateBands(null).ok).toBe(false);
  });

  it('keeps what was typed, and nothing until then', () => {
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const store = createBandStore(storage);
    let calls = 0;
    store.subscribe(() => calls++);
    expect(store.get()).toBeNull();
    expect(store.set({ floor: 2 }).ok).toBe(false);
    expect(store.set(LIMITS).ok).toBe(true);
    expect(createBandStore(storage).get()).toEqual(LIMITS);
    store.clear();
    expect(createBandStore(storage).get()).toBeNull();
    expect(calls).toBe(2);
    m.set(DRIVER.bandsKey, '{bad');
    expect(createBandStore(storage).get()).toBeNull();
  });
});

describe('labelLoad', () => {
  it('has no label without a scale, a delivery date or miles', () => {
    expect(labelLoad(input(), null)).toBeNull();
    expect(labelLoad(input({ trip: trip({ load: load({ delivery: loadStop('asap') }) }) }), LIMITS)).toBeNull();
    expect(labelLoad(input({ trip: trip({ load: load({ miles: { deadhead: null, loaded: null, total: null } }) }) }), LIMITS)).toBeNull();
  });

  it('starts from the appointment before loading, then adds the usual time at the shipper', () => {
    const a = labelLoad(input(), LIMITS)!;
    expect(a).toMatchObject({ startFrom: 'appointment', beforeLoading: true, hoursPer1000: 33, band: 'normal', hadS: null });
    expect(a.spareS).toBe((33 - 11) * 3600);
    expect(a.givenS).toBe(33 * 3600);
    expect(labelLoad(input({ usualServiceS: 19 * 3600 }), LIMITS)).toMatchObject({ startFrom: 'usualService', hoursPer1000: 14, band: 'tight', beforeLoading: false });
  });

  it('starts from the recorded departure, or now with the miles left', () => {
    const left = Date.parse('2026-03-02T20:00:00Z'); // 14:00 at the shipper
    const t = trip({ status: 'loaded', pickup: { arrive: null, depart: at(left) } });
    expect(labelLoad(input({ trip: t }), LIMITS)).toMatchObject({ startFrom: 'departed', hoursPer1000: 27, hadS: 27 * 3600 });
    const live = labelLoad(input({ trip: t, drivenM: 500 * M_PER_MI, now: left + 19.5 * H }), LIMITS)!;
    expect(live).toMatchObject({ startFrom: 'now', hoursPer1000: 15, band: 'tight' });
    expect(live.distanceM).toBeCloseTo(500 * M_PER_MI);
  });

  it('reads a range, a single time and a date alone', () => {
    const range = targetOf(loadStop('03/03/2026 08:00-14:00'))!;
    expect(range.kind).toBe('range');
    expect(range.deadlineTs - range.aimTs!).toBe(6 * H);
    const single = targetOf(loadStop('03/03/2026 08:00'))!;
    expect(single.deadlineTs - single.aimTs!).toBe(DRIVER.singleTimeGraceMin * 60_000);
    expect(targetOf(loadStop('03/03/2026'))).toMatchObject({ kind: 'date', aimTs: null });
    expect(labelLoad(input({ trip: trip({ load: load({ delivery: loadStop('03/03/2026') }) }) }), LIMITS)!.byEndOfDay).toBe(true);
    expect(targetOf(null)).toBeNull();
  });

  it('calls a not-possible load made on time heroic', () => {
    const l = load({ delivery: loadStop('03/02/2026 18:00') });
    const done = (arrive: number) => trip({ load: l, status: 'closed', delivery: { arrive: at(arrive), depart: null } });
    const on = targetOf(l.delivery)!.aimTs!;
    expect(labelLoad(input({ trip: done(on) }), LIMITS)).toMatchObject({ band: 'impossible', heroic: true });
    expect(labelLoad(input({ trip: done(on + H) }), LIMITS)!.heroic).toBe(false);
  });

  it('counts the bands of each week', () => {
    const l = labelLoad(input(), LIMITS)!;
    const counts = weekBandCounts([{ id: 'L1', weekKey: 'w' }, { id: 'none', weekKey: 'w' }], new Map([['L1', l]]));
    expect(counts.get('w')).toEqual({ normal: 1 });
  });
});
