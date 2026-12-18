// The adaptive Weather screen: which card takes the top, the small tiles, the road line's places, and the words of the
// big card. Made-up forecasts.
import { describe, expect, it } from 'vitest';
import { chipOf, pickHero, restTiles, roadBearingAt, roadStops, snowInches, spanOf, windChillC } from '../../../src/weather/heroPick';
import { clockText, heroModel, type HeroCtx } from '../../../src/weather/heroText';
import type { ForecastHour, Hazard } from '../../../src/weather/routeForecast';
import type { RouteWeatherRow } from '../../../src/weather/routeForecastService';
import type { IceLevel } from '../../../src/weather/blackIce';

const H = 3_600_000, T0 = Date.UTC(2026, 11, 18, 15), MI = 1609.344;
const hour = (p: Partial<ForecastHour> = {}): ForecastHour => ({ ts: T0, tempC: 12, precipPct: 0, precipMm: 0, code: 1, windMps: 4, windFromDeg: 270, gustMps: 6, visibilityM: 20_000, isDay: true, dewC: 2, surfaceC: 12, cloudPct: 20, ...p });
const row = (i: number, p: { hazards?: Hazard[]; ice?: IceLevel; hour?: Partial<ForecastHour> | null; lngLat?: [number, number] } = {}): RouteWeatherRow => ({
  cp: { kind: i === 0 ? 'here' : 'way', alongM: i * 50 * MI, aheadM: i * 50 * MI, lngLat: p.lngLat ?? [-100 + i, 41], arriveTs: T0 + i * H },
  place: `Town ${i}`, hour: p.hour === null ? null : hour({ ts: T0 + i * H, ...p.hour }), timezone: 'America/Denver',
  hazards: p.hazards ?? [], ice: { level: p.ice ?? 0, why: p.ice === 2 ? 'Road wet from snow in the last 3 h, road surface at −3°' : '' },
});
const clock = (r: RouteWeatherRow): string => clockText(r.cp.arriveTs, r.timezone);
const ctx = (p: Partial<HeroCtx> = {}): HeroCtx => ({ now: T0, night: false, hereC: 12, hereCode: 1, heading: null, hasRoute: true, loading: false, ...p });

describe('pickHero', () => {
  it('the worst hazard on the way takes the top: ice, storms, snow, wind, fog, heavy rain', () => {
    expect(pickHero([row(0), row(1, { hazards: ['wind'] }), row(2, { hazards: ['snow'] })]).kind).toBe('snow');
    expect(pickHero([row(0), row(1, { hazards: ['snow'] }), row(2, { hazards: ['ice'] })])).toMatchObject({ kind: 'ice', row: { place: 'Town 2' } });
    expect(pickHero([row(0, { hazards: ['heavy-rain'] }), row(1, { hazards: ['fog'] })]).kind).toBe('fog');
    expect(pickHero([row(0, { hazards: ['heavy-rain'] })]).kind).toBe('rain');
    expect(pickHero([row(0, { hazards: ['storm', 'wind'] })]).kind).toBe('storm');
  });
  it('no hazard: the bitter cold, the heat, else a clear sky', () => {
    expect(pickHero([row(0, { hour: { tempC: -12 } }), row(1, { hour: { tempC: -22 } })])).toMatchObject({ kind: 'cold', row: { place: 'Town 1' } });
    expect(pickHero([row(0, { hour: { tempC: 30 } }), row(1, { hour: { tempC: 38 } })])).toMatchObject({ kind: 'hot', row: { place: 'Town 1' } });
    expect(pickHero([row(0), row(1, { hour: { tempC: 22 } })])).toMatchObject({ kind: 'clear', row: null });
    expect(pickHero([]).kind).toBe('clear');
  });
});

describe('the pieces of the big card', () => {
  it('the run of a hazard around the worst place', () => {
    const rows = [row(0), row(1, { hazards: ['snow'] }), row(2, { hazards: ['snow'] }), row(3), row(4, { hazards: ['snow'] })];
    expect(spanOf(rows, rows[2]!, 'snow').map((r) => r.place)).toEqual(['Town 1', 'Town 2']);
  });
  it('about how much snow: water × 10, to the half inch', () => {
    expect(snowInches([row(1, { hour: { precipMm: 2 } }), row(2, { hour: { precipMm: 3 } })])).toBe(2);
  });
  it('the road direction from the neighbours; one place has none', () => {
    const rows = [row(0, { lngLat: [-100, 41] }), row(1, { lngLat: [-99, 41] }), row(2, { lngLat: [-99, 42] })];
    expect(Math.round(roadBearingAt(rows, rows[0]!)!)).toBe(90);
    expect(Math.round(roadBearingAt(rows, rows[2]!)!)).toBe(0);
    expect(roadBearingAt([rows[0]!], rows[0]!)).toBeNull();
  });
  it('wind chill (the US weather service formula), only when cold and windy', () => {
    expect(Math.round(windChillC(-20, 30 / 3.6))).toBe(-33);
    expect(windChillC(15, 10)).toBe(15);
    expect(windChillC(-5, 0.5)).toBe(-5);
  });
});

describe('restTiles', () => {
  const rows = [row(0), row(1, { hazards: ['snow'], hour: { code: 73 } }), row(2, { ice: 1, hour: { gustMps: 14 } }), row(3, { hour: { code: 61 } })];
  it('the three hazards the big card does not show: fine, watch or bad', () => {
    expect(restTiles('snow', rows, clock)).toEqual([
      { key: 'wind', label: 'Wind', level: 1, text: 'Gusts 31' },
      { key: 'ice', label: 'Black ice', level: 1, text: 'Watch' },
      { key: 'rain', label: 'Rain', level: 1, text: 'From 11:00' },
    ]);
    expect(restTiles('clear', [row(0)], clock).map((t) => `${t.label} ${t.text} ${t.level}`)).toEqual(['Snow None 0', 'Wind 13 mph 0', 'Black ice None 0']);
    expect(restTiles('wind', rows, clock)[0]).toEqual({ key: 'snow', label: 'Snow', level: 2, text: 'From 09:00' });
    expect(restTiles('ice', [row(0, { hazards: ['storm'] })], clock)[2]).toEqual({ key: 'rain', label: 'Rain', level: 2, text: 'Storms' });
    expect(restTiles('clear', [row(0, { hour: null })], clock)).toEqual([]);
  });
});

describe('roadStops', () => {
  it('keeps the first, where the weather turns (a hazard starts or ends), the last; at most five', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(i, { hazards: i >= 4 && i <= 6 ? ['snow'] : i === 9 ? ['ice'] : [] }));
    expect(roadStops(rows).map((r) => r.place)).toEqual(['Town 0', 'Town 4', 'Town 7', 'Town 9', 'Town 11']);
    expect(roadStops(rows.slice(0, 3))).toHaveLength(3);
  });
  it('the tag on a place', () => {
    expect(chipOf(row(1, { hazards: ['wind', 'ice'] }))).toEqual({ hazard: 'ice', text: 'Black ice' });
    expect(chipOf(row(1, { hazards: ['wind'], hour: { gustMps: 23.2 } }))!.text).toBe('Gusts 52');
    expect(chipOf(row(1))).toBeNull();
  });
});

describe('heroModel', () => {
  it('snow: when it starts and stops, where, how much, how far you can see', () => {
    const rows = [row(0), row(1, { hazards: ['snow'], hour: { code: 73, precipMm: 2, visibilityM: 800, tempC: -1 } }), row(2, { hazards: ['snow'], hour: { code: 75, precipMm: 4, tempC: -3 } }), row(3)];
    const m = heroModel(pickHero(rows), rows, ctx());
    expect(m).toMatchObject({ kind: 'snow', cap: 'Snow ahead · in 1 h', title: 'Heavy snow\n09:00 – 10:00', sub: 'Town 1 to Town 2' });
    expect(m.stats).toEqual([['2.5 in', 'snow, about'], ['0.5 mi', 'you can see'], ['−3°', 'coldest']]);
    expect(m.bars!.map((b) => b.strong)).toEqual([false, true, true, false]);
    expect(m.ticks).toEqual(['Now', '09:00', '10:00', '11:00']);
  });
  it('wind: the gusts, against the road, with a bar per place and the 40 mph line', () => {
    const rows = [row(0, { lngLat: [-100, 41] }), row(1, { hazards: ['wind'], lngLat: [-99, 41], hour: { gustMps: 23.2, windMps: 13.9, windFromDeg: 180 } }), row(2, { lngLat: [-98, 41] })];
    const m = heroModel(pickHero(rows), rows, ctx());
    expect(m).toMatchObject({ kind: 'wind', big: '52', bigUnit: 'mph', windWords: 'from your right', sub: 'Town 1 · 09:00 MST · steady 31 mph' });
    expect(m.barLine!.label).toBe('40 mph');
    expect(m.bars!.map((b) => b.strong)).toEqual([false, true, false]);
  });
  it('cold: the coldest, the wind chill, the diesel gel line and a tip', () => {
    const rows = [row(0, { hour: { tempC: -14 } }), row(1, { hour: { tempC: -22, windMps: 8 } }), row(2, { hour: { tempC: -18 } })];
    const m = heroModel(pickHero(rows), rows, ctx());
    expect(m).toMatchObject({ kind: 'cold', big: '−22°', bigNote: 'Coldest\nTown 1\n09:00', temps: [-14, -22, -18] });
    expect(m.sub).toBe('Feels like −35° with the wind. No snow, no ice: the cold is the thing to watch.');
    expect(m.tempMark).toEqual({ c: -15, label: '−15°: diesel can gel' });
    expect(m.tip).toBe('Winter fuel or anti-gel before it gets this cold');
  });
  it('clear: the temperature here, the warmest and coolest on the way; asks for a route without one', () => {
    const rows = [row(0, { hour: { tempC: 18 } }), row(1, { hour: { tempC: 24 } }), row(2, { hour: { tempC: 15 } })];
    expect(heroModel(pickHero(rows), rows, ctx({ hereC: 18 }))).toMatchObject({ title: 'Clear all\nthe way', big: '18°', sub: 'Mostly clear here, dry roads to Town 2 · 10:00 MST', stats: [['24°', 'warmest'], ['15°', 'coolest'], ['13 mph', 'strongest wind']] });
    expect(heroModel(pickHero([]), [], ctx({ hasRoute: false })).sub).toBe('Put a route on the map to see what is ahead.');
    expect(heroModel(pickHero([]), [], ctx({ loading: true })).title).toBe('Checking the route…');
  });
  it('black ice: the road surface temperature and why', () => {
    const rows = [row(0), row(1, { hazards: ['ice'], ice: 2, hour: { surfaceC: -3, tempC: -1 } })];
    const m = heroModel(pickHero(rows), rows, ctx());
    expect(m).toMatchObject({ kind: 'ice', cap: 'Black ice · in 1 h', big: '−3°', bigNote: 'road surface' });
    expect(m.sub).toBe('Town 1 · 09:00 MST. Road wet from snow in the last 3 h, road surface at −3°');
  });
});
