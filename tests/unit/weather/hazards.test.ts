// Black ice from the forecast, and what the Weather screen leads with: the worst hazard, rain and snow bars, the ice
// scale, the wind against the truck, and a truck stop before the worst. Made-up forecasts and stops.
import { describe, expect, it } from 'vitest';
import { iceRisk } from '../../../src/weather/blackIce';
import { iceScale, precipBars, precipWorst, stopBefore, windAhead, windSide, worstAhead } from '../../../src/weather/hazardSummary';
import type { ForecastHour, Hazard } from '../../../src/weather/routeForecast';
import type { RouteWeatherRow } from '../../../src/weather/routeForecastService';
import type { IceLevel } from '../../../src/weather/blackIce';
import type { StopOnRoute } from '../../../src/stops/truckStops';

const H = 3_600_000, T0 = Date.UTC(2026, 11, 18, 15), MI = 1609.344;
const hour = (p: Partial<ForecastHour> = {}): ForecastHour => ({ ts: T0, tempC: 5, precipPct: 0, precipMm: 0, code: 3, windMps: 4, windFromDeg: 270, gustMps: 6, visibilityM: 20_000, isDay: true, dewC: -5, surfaceC: 5, cloudPct: 80, ...p });

describe('iceRisk', () => {
  it('freezing rain is high', () => {
    expect(iceRisk([], hour({ code: 66 })).level).toBe(2);
  });
  it('a road wet from snow in the last hours, now frozen, is high, and says why', () => {
    const hours = [hour({ ts: T0 - 2 * H, code: 73, precipMm: 1.2, surfaceC: 0.5 }), hour({ ts: T0 - H, code: 3, precipMm: 0.1, surfaceC: -1 }), hour({ ts: T0, code: 0, precipMm: 0, surfaceC: -3, tempC: -4, cloudPct: 5 })];
    const r = iceRisk(hours, hours[2]!);
    expect(r.level).toBe(2);
    expect(r.why).toBe('Road wet from snow in the last 3 h, road surface at −3°, clear sky');
  });
  it('wet near freezing, or moist air near freezing, is watch; dry and cold, or wet and warm, is low', () => {
    expect(iceRisk([hour({ precipMm: 1, code: 61, surfaceC: 1 })], hour({ precipMm: 1, code: 61, surfaceC: 1 })).level).toBe(1);
    expect(iceRisk([], hour({ surfaceC: 0, tempC: 0, dewC: -1 })).level).toBe(1);
    expect(iceRisk([], hour({ surfaceC: -8, tempC: -6, dewC: -15 })).level).toBe(0);
    expect(iceRisk([hour({ precipMm: 3, code: 63 })], hour({ precipMm: 3, code: 63, surfaceC: 8 })).level).toBe(0);
  });
  it('no surface temperature: the air stands in', () => {
    expect(iceRisk([], hour({ code: 61, precipMm: 1, surfaceC: null, tempC: -1 })).level).toBe(2);
  });
});

const row = (i: number, p: { hazards?: Hazard[]; ice?: IceLevel; why?: string; hour?: Partial<ForecastHour> | null; place?: string } = {}): RouteWeatherRow => ({
  cp: { kind: i === 0 ? 'here' : 'way', alongM: i * 50 * MI, aheadM: i * 50 * MI, lngLat: [-100 + i, 41], arriveTs: T0 + i * H },
  place: p.place ?? `Town ${i}`, hour: p.hour === null ? null : hour({ ts: T0 + i * H, ...p.hour }), timezone: 'America/Denver',
  hazards: p.hazards ?? [], ice: { level: p.ice ?? 0, why: p.why ?? '' },
});

describe('the summary', () => {
  const rows = [
    row(0),
    row(1, { hazards: ['wind'], hour: { gustMps: 20 } }),
    row(2, { hazards: ['snow'], hour: { code: 75, precipMm: 3 }, ice: 1, why: 'Wet road near freezing (1°)' }),
    row(3, { hazards: ['ice', 'wind'], hour: { gustMps: 26 }, ice: 2, why: 'Road wet from snow in the last 3 h, road surface at −3°' }),
    row(4, { hour: null }),
  ];
  it('the worst is black ice before snow before wind, the earliest of a kind', () => {
    const w = worstAhead(rows)!;
    expect(w.hazard).toBe('ice');
    expect(w.row.place).toBe('Town 3');
    expect(w.title).toBe('Black ice likely');
    expect(w.why).toContain('road surface at −3°');
    expect(worstAhead([row(0), row(1, { hazards: ['wind'], hour: { gustMps: 25 } })])!.title).toBe('Gusts 56 mph');
    expect(worstAhead([row(0)])).toBeNull();
  });
  it('rain and snow: a bar per place with a forecast, the heaviest in words', () => {
    const bars = precipBars(rows);
    expect(bars).toHaveLength(4);
    expect(bars.map((b) => b.level)).toEqual([0, 0, 2, 0]);
    expect(bars[2]!.snow).toBe(true);
    expect(precipWorst(rows)).toMatchObject({ text: 'Heavy snow near Town 2', heavy: true });
    expect(precipWorst([row(0), row(1)])).toBeNull();
  });
  it('the ice scale: now, the first watch, the first high', () => {
    const s = iceScale(rows);
    expect(s.now).toBe(0);
    expect(s.watch!.place).toBe('Town 2');
    expect(s.high!.place).toBe('Town 3');
  });
  it('the strongest gust ahead', () => {
    expect(windAhead(rows)).toMatchObject({ mph: 58, strong: true });
  });
  it('the wind against the truck', () => {
    expect(windSide(270, 0)).toMatchObject({ side: 'left', text: 'from your left', relDeg: 270 });
    expect(windSide(90, 0).text).toBe('from your right');
    expect(windSide(10, 350).text).toBe('head-on');
    expect(windSide(180, 0).text).toBe('from behind');
  });
  it('a truck stop before the hazard: the last one far enough before it, still ahead of the truck', () => {
    const stop = (mi: number, offM = 200): StopOnRoute => ({ alongM: mi * MI, offM, stop: { ref: String(mi), brand: 'pilot', name: 'Made-up Stop', lngLat: [0, 0], street: '', city: 'Town', state: 'WY' } });
    const list = [stop(20), stop(120), stop(140, 5_000), stop(145), stop(195)];
    expect(stopBefore(list, 200 * MI, 30 * MI)!.alongM).toBe(145 * MI); // 195 is too close, 140 is off the road
    expect(stopBefore(list, 200 * MI, 150 * MI)).toBeNull(); // already past them
    expect(stopBefore([stop(10)], 400 * MI, 0)).toBeNull(); // too far before
  });
});
