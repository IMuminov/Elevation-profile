// The tank learned from the gauge readings of the fill-ups. All made up.
import { describe, expect, it } from 'vitest';
import { TANK } from '../../../src/config';
import { detailLine, parseFillups, type Fillup } from '../../../src/fuel/fillups';
import { pendingFillup } from '../../../src/sync/applyPending';
import { sameTruck, tankBasis, tankModels } from '../../../src/fuel/tankModel';

const fill = (day: number, gallons: number, gaugePct?: number, extra: Partial<Fillup> = {}): Fillup => {
  const when = `2026-11-${String(day).padStart(2, '0')}T08:00`;
  return { id: `f${day}`, gallons, pricePerGal: 4, totalUsd: gallons * 4, retailPerGal: null, receiptNo: null, odometer: null, engineMinutes: null,
    tz: 'UTC', when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: `${when}:00Z`, ...(gaugePct === undefined ? {} : { gaugePct }), ...extra };
};
const NOW = Date.parse('2026-11-27T12:00:00Z');
/** A moment in the Volvo, whose tanks are known (picked up Dec 19, 2026). */
const VOLVO = Date.parse('2027-02-27T12:00:00Z');
const model = (f: Fillup[], swaps: number[] = []) => tankModels(f, swaps)(NOW);
const span = (m: { fullGal: number; belowEGal: number }): number => m.fullGal - m.belowEGal;

describe('the tank model', () => {
  it('no gauge reading: the starting guess, and it says so', () => {
    const m = model([fill(1, 120)]);
    expect(m).toMatchObject({ readings: 0 });
    expect(m.fullGal).toBeCloseTo(230, 6);
    expect(m.belowEGal).toBeCloseTo(55, 6);
    expect(tankBasis(m)).toBe('tank ≈ 230 gal, a guess until a fill-up has a gauge reading');
  });
  it('every reading moves it closer to a bigger tank (220 gal from F to E)', () => {
    const at = [25, 10, 50, 20, 15];
    const fills = at.map((g, i) => fill(i + 1, 220 * (1 - g / 100), g));
    const err = fills.map((_, i) => Math.abs(span(model(fills.slice(0, i + 1))) - 220));
    for (let i = 1; i < err.length; i++) expect(err[i]!).toBeLessThan(err[i - 1]!);
    expect(err[0]!).toBeLessThan(6);
    expect(err.at(-1)!).toBeLessThan(2);
    expect(tankBasis(model(fills))).toMatch(/learned from 5 gauge readings$/);
    expect(model(fills).maxFillGal).toBeLessThan(model([]).maxFillGal + 1e-9);
  });
  it('noisy readings average out; a smaller tank is learned too', () => {
    const off = [4, -6, 5, -3, 2, -4];
    expect(Math.abs(span(model(off.map((e, i) => fill(i + 1, 140 * 0.8 + e, 20)))) - 140)).toBeLessThan(4);
  });
  it('a top-up from high on the gauge says little, a fill-up from low says a lot', () => {
    const high = span(model([fill(1, 44, 80)])), low = span(model([fill(1, 198, 10)])); // both 220 gal from F to E
    expect(high - TANK.spanGal).toBeLessThan((low - TANK.spanGal) / 1.5);
    expect(model([fill(1, 10, 95)]).readings).toBe(0);
  });
  it('partial fill-ups teach nothing; a fill split over two receipts is one, from the first gauge', () => {
    expect(model([fill(1, 60, 25, { partial: true })]).readings).toBe(0);
    const two = model([fill(1, 100, 20), fill(1, 76, 65, { id: 'b', when: '2026-11-01T08:10' })]);
    expect(two.readings).toBe(1);
    expect(span(two)).toBeCloseTo(span(model([fill(1, 176, 20)])), 6);
  });
  it('an impossible reading is ignored; one the others contradict is left out', () => {
    expect(model([fill(1, 150, 85)]).readings).toBe(0); // 1,000 gal from F to E
    const good = [fill(1, 165, 25), fill(2, 176, 20), fill(3, 198, 10)];
    const m = model([...good, fill(4, 80, 20)]);
    expect(m.readings).toBe(3);
    expect(span(m)).toBeCloseTo(span(model(good)), 6);
  });
  it('it holds at least what once went in, but a typing mistake does not make it grow', () => {
    expect(model([fill(1, 245)]).fullGal).toBe(245);
    expect(model([fill(1, 420)]).fullGal).toBeCloseTo(230, 6);
  });
  it('another truck starts over', () => {
    const swap = Date.parse('2026-11-10T00:00:00Z');
    const fills = [fill(1, 176, 20), fill(2, 198, 10), fill(12, 120, 25)];
    const of = tankModels(fills, [swap]);
    expect(of(fills[0]!).readings).toBe(2);
    expect(of(NOW).readings).toBe(1);
    expect(span(of(NOW))).toBeLessThan(TANK.spanGal);
    expect(sameTruck(fills, NOW, [swap]).map((f) => f.id)).toEqual(['f12']);
    // the change in the config (Dec 19, 2026) counts without the mileage log
    const before = fill(1, 176, 20, { id: 'old', when: '2026-12-10T08:00' });
    expect(tankModels([before], [])(VOLVO).readings).toBe(0);
  });
});

describe('the Volvo: two 125-gallon tanks, filled to 95%', () => {
  const at = (day: number, gallons: number, gaugePct?: number): Fillup => fill(day, gallons, gaugePct, { when: `2027-02-${String(day).padStart(2, '0')}T08:00` });
  const volvo = (f: Fillup[], swaps: number[] = []) => tankModels(f, swaps)(VOLVO);

  it('is full at 237.5 gal, and 201 gal fill it from 10% on the dash', () => {
    const m = volvo([at(1, 120)]);
    expect(m.fullGal).toBeCloseTo(237.5, 6);
    expect(m.maxFillGal).toBe(250);
    expect(span(m) * 0.9).toBeCloseTo(201, 6);
    expect(m.belowEGal).toBeCloseTo(14.17, 1);
    expect(tankBasis(m)).toBe('tank 238 gal (95% of 250)');
  });
  it('gauge readings still move E, never the size; E is never below empty', () => {
    const m = volvo([at(1, 105, 50), at(5, 158, 25)]); // 210 gal from F to E
    expect(m.fullGal).toBeCloseTo(237.5, 6);
    expect(span(m)).toBeLessThan(volvo([]).fullGal - volvo([]).belowEGal);
    expect(tankBasis(m)).toBe('tank 238 gal (95% of 250), gauge learned from 2 gauge readings');
    expect(volvo([1, 5, 9, 13].map((d) => at(d, 230, 15))).belowEGal).toBe(0);
  });
  it('a top-off past 95% counts, more than 250 gal does not', () => {
    expect(volvo([at(1, 243)]).fullGal).toBe(243);
    expect(volvo([at(1, 260)]).fullGal).toBeCloseTo(237.5, 6);
  });
  it('each fill-up gets its own truck; the same change in the mileage log is still the Volvo, a later one is not', () => {
    const old = fill(2, 120), now = at(1, 120);
    const of = tankModels([old, now], []);
    expect(of(old).fullGal).toBeCloseTo(230, 6);
    expect(of(now).fullGal).toBeCloseTo(237.5, 6);
    expect(volvo([now], [Date.parse('2026-12-19T20:00:00Z')]).nominalGal).toBe(250);
    expect(volvo([now], [Date.parse('2027-02-10T00:00:00Z')]).nominalGal).toBeUndefined();
  });
});

describe('the gauge on a fill-up', () => {
  const raw = { id: 'x1', gallons: 120, pricePerGal: 4, when: '2027-02-01T08:00', whenIsNow: false, location: {} };
  it('is read from the bot, shown, and anything out of range is dropped', () => {
    const [f] = parseFillups([{ ...raw, gaugePct: 25 }]);
    expect(f!.gaugePct).toBe(25);
    expect(detailLine(f!)).toContain('gauge 25% before');
    for (const g of [-1, 101, '25', null]) expect(parseFillups([{ ...raw, gaugePct: g }])[0]!.gaugePct).toBeUndefined();
  });
  it('counts at once while the fill-up waits to be sent', () => {
    const body = { id: 'x1', gaugePct: 0, gallons: 120, pricePerGal: 4, when: null, place: { text: 'Made-up' } };
    const c = { id: 'c1', kind: 'fuelup.add', path: '/fuelups', body, createdAt: NOW, state: 'waiting' } as unknown as Parameters<typeof pendingFillup>[0];
    expect(parseFillups([pendingFillup(c, new Date(NOW))])[0]!.gaugePct).toBe(0);
  });
});
