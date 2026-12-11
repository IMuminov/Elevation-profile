import { describe, expect, it } from 'vitest';
import { biggestCauses, causesLine, dayFuelValue, daySubtitle, drivingLine, fuelHero, fuelOfWaterfall, intervalsLine, stopsLine, waterfallNotes, weatherLine } from '../../../src/trip/daySummary';
import type { Detention, FillupInterval } from '../../../src/trip/link';
import type { Waterfall } from '../../../src/trip/modelTotals';
import type { TripStats } from '../../../src/trip/tripStats';
import type { TripWeather } from '../../../src/trip/tripWeather';

const M_PER_MI = 1609.344;
const parts = (p: Partial<Waterfall['parts']>): Waterfall['parts'] => {
  const q = { baseline: 0, terrain: 0, wind: 0, idle: 0, speed: 0, stopGo: 0, total: 0, ...p };
  q.total = q.baseline + q.terrain + q.wind + q.idle + q.speed + q.stopGo;
  return q;
};
const wf = (p: Partial<Waterfall['parts']>, o: Partial<Waterfall> = {}): Waterfall => ({
  id: 'selected', title: 'The selected days', fromTs: 0, toTs: 1, parts: parts(p), idleUnknownGal: 0, distanceM: 100 * M_PER_MI,
  measured: null, price: null, vsMeasured: null, noWeatherShare: 0, calib: null, ...o,
});
const det = (detentionS: number): Detention => ({ kind: 'delivery', label: 'X', loadNo: null, detentionS, onSiteS: detentionS + 7200, text: '' }) as Detention;

describe('daySubtitle', () => {
  it('shows only the distance before the day was analysed', () => { expect(daySubtitle(142 * M_PER_MI, null)).toBe('142 mi'); });
  it('adds driving time and stops once known, singular for one', () => {
    expect(daySubtitle(142 * M_PER_MI, { movingS: 12_000, stops: 4 })).toBe('142 mi · 3 h 20 min driving · 4 stops');
    expect(daySubtitle(5 * M_PER_MI, { movingS: 600, stops: 1 })).toBe('5.0 mi · 10 min driving · 1 stop');
  });
});

describe('fuel of a day', () => {
  it('is modelled mpg and dollars from the waterfall', () => {
    const f = fuelOfWaterfall(wf({ baseline: 14, terrain: 6 }, { price: { perGal: 4, label: 'x' } }));
    expect(f?.mpg).toBeCloseTo(5, 5);
    expect(f?.usd).toBeCloseTo(80, 5);
  });
  it('is null without gallons, and dollars are null without a price', () => {
    expect(fuelOfWaterfall(undefined)).toBeNull();
    expect(fuelOfWaterfall(wf({}))).toBeNull();
    expect(fuelOfWaterfall(wf({ baseline: 10 }))?.usd).toBeNull();
  });
  it('is written with ≈ and whole dollars; nothing before the day was opened', () => {
    expect(dayFuelValue({ mpg: 6.04, usd: 1234.4 })).toEqual({ value: '≈ 6.0 mpg', sub: '≈ $1,234 fuel' });
    expect(dayFuelValue({ mpg: null, usd: null })).toBeNull();
    expect(dayFuelValue(undefined)).toBeNull();
  });
});

describe('the biggest causes', () => {
  it('leaves out the baseline and tiny or negative causes, biggest first, at most two', () => {
    const w = wf({ baseline: 20, terrain: 5, wind: -2, idle: 1.5, speed: 3, stopGo: 0.01 });
    expect(biggestCauses(w).map((c) => c.label)).toEqual(['Terrain', 'Speed over 72 mph']);
    expect(biggestCauses(w, 5).map((c) => c.label)).toEqual(['Terrain', 'Speed over 72 mph', 'Idle']);
  });
  it('makes the subtitle, or says why there is none', () => {
    expect(causesLine(wf({ baseline: 20, terrain: 5, idle: 1.5 }), 'ready')).toBe('Terrain 5.0 gal · Idle 1.5 gal');
    expect(causesLine(wf({ baseline: 20 }), 'ready')).toBe('20.0 gal, close to the baseline');
    expect(causesLine(undefined, 'ready')).toBe('No driving to model');
    expect(causesLine(undefined, 'loading')).toBe('Working it out…');
    expect(causesLine(undefined, 'failed')).toContain('Tap to try again');
  });
});

describe('stops, intervals, driving lines', () => {
  it('counts the detentions that went over the free time', () => {
    expect(stopsLine(4, [det(4200), det(0)])).toBe('4 stops · 1 detention (1 h 10 min)');
    expect(stopsLine(1, [])).toBe('1 stop · no detention');
    expect(stopsLine(5, [det(3600), det(1800)])).toBe('5 stops · 2 detentions (1 h 30 min)');
  });
  it('counts the usable intervals', () => {
    const i = (usable: boolean) => ({ usable }) as FillupInterval;
    expect(intervalsLine([i(true), i(false)])).toBe('1 usable of 2');
    expect(intervalsLine([])).toBe('None in these days');
  });
  it('writes the driving line from the stats', () => {
    const s = { harsh: { total: 3 }, engineOnAvgMph: { high: 56.4, low: 55.4 } } as TripStats;
    expect(drivingLine(s)).toBe('3 harsh events · 55.9 mph engine-on avg');
    expect(drivingLine({ harsh: { total: 1 }, engineOnAvgMph: null } as TripStats)).toBe('1 harsh event');
  });
});

describe('weatherLine', () => {
  const w = (s: Partial<TripWeather['summary']>): TripWeather => ({ summary: { windMps: 6, headMps: -5.8, tempMinC: 5, tempMaxC: 5, wetS: 3060, ...s } }) as unknown as TripWeather;
  it('says tailwind, the temperature and the rain', () => { expect(weatherLine(w({}), 'ready')).toBe('13 mph tailwind · 41°F · 51 min rain'); });
  it('says headwind, a temperature range, and no rain part when dry', () => {
    expect(weatherLine(w({ headMps: 4.5, tempMaxC: 15, wetS: 0 }), 'ready')).toBe('10 mph headwind · 41°F – 59°F');
  });
  it('falls back to the wind speed when the head/tail part is negligible, and handles missing weather', () => {
    expect(weatherLine(w({ headMps: 0.1, tempMinC: null }), 'ready')).toBe('13 mph wind · 51 min rain');
    expect(weatherLine(w({ windMps: null }), 'ready')).toBe('No weather found along the track');
    expect(weatherLine(null, 'failed')).toContain('Tap to try again');
    expect(weatherLine(null, 'loading')).toBe('Getting the weather…');
  });
});

describe('the fuel hero and its notes', () => {
  const measured = { gallons: 100, mpg: 6.9, miles: 690, source: 'odometer' as const, toFillupId: 'f' };
  it('shows burned, model and the gap', () => {
    expect(fuelHero(wf({ baseline: 90 }, { measured, vsMeasured: -0.1 }))).toEqual({ burned: '100.0 gal', model: '90.0 gal', gap: '−10 %' });
    expect(fuelHero(wf({ baseline: 90 }))).toEqual({ burned: '—', model: '90.0 gal', gap: '—' });
  });
  it('keeps the dollars, the accuracy and the caveats for the info sheet', () => {
    const notes = waterfallNotes(wf({ baseline: 90 }, { measured, vsMeasured: -0.1, price: { perGal: 3.5, label: 'Pilot' }, idleUnknownGal: 1, noWeatherShare: 0.2 }), false);
    expect(notes[0]).toContain('6.90 mpg');
    expect(notes[1]).toContain('$315.00 at $3.50/gal (Pilot)');
    expect(notes.join(' ')).toContain('10 % under the fill-up gallons');
    expect(notes.join(' ')).toContain('priors only');
    expect(notes.join(' ')).toContain('add up to 1.0 gal');
    expect(notes.join(' ')).toContain('20 % of the driving no weather');
  });
  it('adds the honest accuracy of a calibrated interval', () => {
    const calib = { looErr: 0.08, priorErr: -0.2, fitErr: 0.01 } as Waterfall['calib'];
    expect(waterfallNotes(wf({ baseline: 90 }, { measured, vsMeasured: -0.1, calib }), true).join(' ')).toContain('Honest accuracy +8 %');
  });
});
