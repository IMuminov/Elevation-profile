// The Trip screen's four answers (design C, 2026-12-20): pure, on made-up trips built from the fixture's first trip.
import { describe, expect, it } from 'vitest';
import { WORK } from '../../../src/config';
import { defaultCosts } from '../../../src/money/costs';
import { buildWork } from '../../../src/work/model';
import type { Phase, TimeSplit, Trip } from '../../../src/work/types';
import { costAnswer, fuelLine, madeAnswer, median, peersOf, shortTitle, tripSubtitle } from '../../../src/weeks-page/tripAnswers';
import { arrivalBox, drivingBox, mileageBox, pickupBox, roadBox, timeAnswer, wentAnswer } from '../../../src/weeks-page/tripWent';
import { FIXTURE, stop, Z } from './helpers';

const base: Trip = buildWork({ loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: defaultCosts(), estimates: {}, edits: {}, facts: [], enrich: {}, stops: FIXTURE.stops, now: FIXTURE.now }).trips[0]!;
const H = 3_600_000;
const T0 = Z('2026-12-08T13:00:00Z'); // Tue 8:00 AM Eastern

const noTime: TimeSplit = { movingS: null, stoppedS: null, idleS: null, offS: null, unknownS: null, unrecordedS: null };
const phases = (start: number, pickH: number, loadedH: number, dropH: number, loadedTime: TimeSplit = noTime): Phase[] => [
  { kind: 'pickup', startTs: start, endTs: start + pickH * H, time: noTime },
  { kind: 'loaded', startTs: start + pickH * H, endTs: start + (pickH + loadedH) * H, time: loadedTime },
  { kind: 'delivery', startTs: start + (pickH + loadedH) * H, endTs: start + (pickH + loadedH + dropH) * H, time: noTime },
];

/** A closed made-up trip starting `day` days after T0, earning `earned`. */
function trip(id: string, day: number, earned: number | null, over: Partial<Trip> = {}): Trip {
  const start = T0 + day * 24 * H;
  return {
    ...base, id, status: 'closed', startTs: start, endTs: start + 26 * H, phases: phases(start, 1.5, 23.5, 1), stops: [],
    money: { ...base.money, grossUsd: 2400, cutUsd: 288, fuelUsd: 482, tollsUsd: 58, earnedUsd: earned },
    miles: { loaded: { v: 870, src: 'board', est: false }, gps: null, coverage: null },
    fuel: { ...base.fuel, gal: 128, mpg: 6.8, measuredShare: 1 },
    driving: null, terrain: null, weather: null, ...over,
  };
}

describe('usual and rank', () => {
  it('median of odd and even counts, none for empty', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it('peers are the closed trips before, at most usualTrips − 1', () => {
    const all = Array.from({ length: 20 }, (_, i) => trip(`T${i}`, i, 1000 + i));
    const me = all[19]!;
    const p = peersOf(all, me);
    expect(p).toHaveLength(WORK.ui.usualTrips - 1);
    expect(p.every((x) => x.startTs! < me.startTs!)).toBe(true);
    expect(peersOf([...all, { ...trip('LIVE', 18.5, 1), status: 'loaded' }], me).some((x) => x.id === 'LIVE')).toBe(false);
  });
  it('ranks this trip among its last trips and places it on the strip', () => {
    const others = [400, 1330, 1300, 1400, 1710].map((v, i) => trip(`P${i}`, i, v));
    const me = trip('ME', 10, 1572);
    const a = madeAnswer(me, [...others, me]);
    expect(a.value).toBe('$1,572');
    expect(a.tone).toBe('ok');
    expect(a.rank).toBe('2nd best of your last 6 trips');
    expect(a.strip!.lo).toBe('$400');
    expect(a.strip!.hi).toBe('$1,710');
    expect(a.strip!.usual).toBe('usual $1,330');
    expect(a.strip!.me).toBeCloseTo((1572 - 400) / (1710 - 400), 6);
    expect(a.sub).toMatch(/^from \$2,400 gross/);
    expect(madeAnswer(trip('TOP', 10, 5000), [...others]).rank).toBe('Best of your last 6 trips');
    expect(madeAnswer(trip('LOW', 10, 10), [...others]).rank).toBe('Lowest of your last 6 trips');
  });
  it('no rank with too few trips before; a live trip asks "will"', () => {
    const a = madeAnswer(trip('ME', 3, 900), [trip('A', 0, 800), trip('B', 1, 700)]);
    expect(a.rank).toBeNull();
    expect(a.strip).toBeNull();
    expect(madeAnswer({ ...trip('L', 3, 900), status: 'loaded' }, []).caption).toBe('How much will I make?');
  });
});

describe('what it cost', () => {
  it('fuel, company and tolls add up to gross − earned', () => {
    const me = trip('ME', 0, 1572);
    const c = costAnswer(me, [me]);
    expect(c.parts.map((p) => p.id)).toEqual(['fuel', 'cut', 'tolls']);
    expect(c.value).toBe('$828');
    expect(c.sub).toBe('35 % of the gross');
    expect(c.parts[0]!.share).toBe(1);
    expect(c.parts[1]!.note).toBe('12 %');
  });
  it('fuel against the usual fuel per loaded mile', () => {
    const others = [0, 1, 2].map((i) => trip(`P${i}`, i, 1000, { money: { ...base.money, fuelUsd: 513, earnedUsd: 1000 } }));
    expect(fuelLine(trip('ME', 5, 1572), others)).toEqual({ text: 'Fuel was $31 less than usual for 870 miles.', tone: 'ok' });
    expect(fuelLine(trip('ME', 5, 1572, { money: { ...base.money, fuelUsd: 560 } }), others)!.tone).toBe('warn');
    expect(fuelLine(trip('ME', 5, 1572, { money: { ...base.money, fuelUsd: 515 } }), others)!.text).toBe('Fuel was about usual for 870 miles.');
    expect(fuelLine(trip('ME', 5, 1572), others.slice(0, 2))).toBeNull();
  });
});

describe('how long', () => {
  it('without a recording: shipper, on the road, receiver', () => {
    const a = timeAnswer(trip('ME', 0, 1), T0 + 40 * H);
    expect(a.value).toBe('1 d 2 h');
    expect(a.parts.map((p) => p.id)).toEqual(['pickup', 'road', 'delivery']);
    expect(a.recorded).toBe(false);
  });
  it('with a recording the loaded phase splits into driving, rest, fuel and other stops, adding up', () => {
    const start = T0;
    const loadedTime = { movingS: 13 * 3600, stoppedS: 10 * 3600, idleS: 3900, offS: 6 * 3600, unknownS: 0, unrecordedS: 0 };
    const t = trip('ME', 0, 1, {
      phases: phases(start, 1.5, 23.5, 1, loadedTime),
      stops: [stop('rest', new Date(start + 12 * H).toISOString(), new Date(start + 20 * H).toISOString()), stop('fuel', new Date(start + 5 * H).toISOString(), new Date(start + 5.5 * H).toISOString())],
    });
    const a = timeAnswer(t, start + 40 * H);
    const by = Object.fromEntries(a.parts.map((p) => [p.id, p.hours]));
    expect(by).toMatchObject({ pickup: 1.5, driving: 13, rest: 8, fuel: 0.5, other: 2, delivery: 1 });
    expect(a.parts.reduce((s, p) => s + p.hours, 0)).toBeCloseTo(26, 6);
    expect(a.idle).toBe('Engine idling 1 h 5 min of it');
  });
});

describe('how it went', () => {
  const at = (ts: number, src: 'gps' | 'board' = 'gps') => ({ ts, src });
  // the fixture load's delivery appointment
  const appt = Z('2026-11-10T19:00:00Z'); // 11-10-2026 14:00 Eastern
  it('arrival: early, on time, late, or only the appointment', () => {
    const t = trip('ME', 0, 1);
    expect(arrivalBox({ ...t, delivery: { arrive: at(appt - 38 * 60_000), depart: null } })).toMatchObject({ text: '38 min early', tone: 'good' });
    expect(arrivalBox({ ...t, delivery: { arrive: at(appt + 10 * 60_000), depart: null } })).toMatchObject({ text: 'Right on time', tone: 'good' });
    expect(arrivalBox({ ...t, delivery: { arrive: at(appt + 72 * 60_000), depart: null } })).toMatchObject({ text: '1 h 12 min late', tone: 'warn', label: 'Late' });
    expect(arrivalBox({ ...t, delivery: { arrive: at(appt, 'board'), depart: null } }).tone).toBe('none');
  });
  it('mileage against the usual, the shipper wait, driving and the road', () => {
    const others = [6.4, 6.5, 6.6].map((mpg, i) => trip(`P${i}`, i, 1, { fuel: { ...base.fuel, mpg } }));
    expect(mileageBox(trip('ME', 5, 1), others)).toMatchObject({ text: '6.8 vs usual 6.5', tone: 'good' });
    expect(mileageBox(trip('ME', 5, 1, { fuel: { ...base.fuel, mpg: 6 } }), others).tone).toBe('warn');
    const seen = { pickup: { arrive: at(T0), depart: at(T0 + 1.5 * H) } };
    expect(pickupBox(trip('ME', 0, 1, seen), T0 + 40 * H)).toMatchObject({ text: '1 h 30 min wait', tone: 'warn' });
    expect(pickupBox(trip('ME', 0, 1, { ...seen, phases: phases(T0, 1, 23.5, 1) }), T0 + 40 * H)).toMatchObject({ text: '1 h at the shipper', tone: 'good' });
    expect(pickupBox(trip('ME', 0, 1, { pickup: { arrive: at(T0, 'board'), depart: null } }), T0).tone).toBe('none');
    const drv = { movingAvgMph: 55, cruiseGpsMph: 64, overTargetS: 0, harsh: 2, harshPer100Mi: 0.2 };
    expect(drivingBox(trip('ME', 0, 1, { driving: drv }))).toMatchObject({ text: '2 hard brakes or turns', tone: 'good' });
    expect(drivingBox(trip('ME', 0, 1, { driving: { ...drv, harsh: 9 } })).tone).toBe('warn');
    const road = roadBox(trip('ME', 0, 1, {
      terrain: { src: 'gps', climbM: 2987, descentM: 2900, maxElevM: 780, minElevM: 10, steepestPct: 5, milesByGrade: [870], trustedShare: 1 },
      weather: { tempMinC: -1, tempMaxC: 10, tempMeanC: 4, headMps: 2, wetS: 7200, snowS: 0 },
    }));
    expect(road.text).toBe('9,800 ft climb · 2 h rain · down to −1°C');
    expect(roadBox(trip('ME', 0, 1)).tone).toBe('none');
  });
  it('one word over the judged boxes', () => {
    const t = trip('ME', 0, 1, { delivery: { arrive: at(appt - 38 * 60_000), depart: null }, pickup: { arrive: at(T0), depart: at(T0 + 1.5 * H) }, driving: { movingAvgMph: 55, cruiseGpsMph: 64, overTargetS: 0, harsh: 2, harshPer100Mi: 0.2 } });
    const others = [6.4, 6.5, 6.6].map((mpg, i) => trip(`P${i}`, -5 + i, 1, { fuel: { ...base.fuel, mpg } }));
    expect(wentAnswer(t, others, T0 + 40 * H)).toMatchObject({ word: 'Good', sub: '3 of 4 went well' });
    expect(wentAnswer(trip('ME', 0, 1, { fuel: { ...base.fuel, mpg: null } }), [], T0).word).toBeNull();
    // one judged thing is too little for a word
    const one = wentAnswer(trip('ME', 0, 1, { status: 'loaded', fuel: { ...base.fuel, mpg: null }, driving: { movingAvgMph: 55, cruiseGpsMph: 64, overTargetS: 0, harsh: 0, harshPer100Mi: 0 } }), [], T0);
    expect(one).toMatchObject({ word: null, sub: 'Too little recorded to judge yet: 1 of 1 went well.' });
  });
});

describe('the bar', () => {
  it('short title and the days, miles and status', () => {
    const t = trip('ME', 0, 1);
    expect(shortTitle(t)).toBe('Springfield → Fairview');
    expect(tripSubtitle(t, T0 + 40 * H)).toBe('Dec 8 – 9 · 870 mi · Closed');
  });
});

describe('a trip under way (audit, 2026-12-26)', () => {
  const others = [0, 1, 2, 3].map((d) => trip(`O${d}`, d, 1500));
  const live = (aheadUsd: number | null): Trip => ({ ...trip('L', 6, 1500), status: 'loaded', fuel: { ...base.fuel, gal: 20, mpg: null, aheadUsd } });
  it('takes the fuel still ahead off what it will make', () => {
    expect(madeAnswer(live(400), others).value).toContain('1,100');
    expect(madeAnswer(live(null), others).sub).toContain('only the fuel so far is taken off');
  });
  it('compares its fuel with the usual only once delivered', () => expect(fuelLine(live(400), others)).toBeNull());
});
