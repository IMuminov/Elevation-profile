// The share of stopped time with the engine on, by kind of place and temperature, scaled to agree with the dash. Shares
// only: turning hours into gallons is left to the caller. Pure.
import { DRIVER } from '../config';
import type { DashIdle, IdleShare, IdleStats, Row, StopPlace, WeatherBin } from './types';

export function weatherBin(tempMeanC: number | null | undefined): WeatherBin {
  if (tempMeanC === null || tempMeanC === undefined) return 'unknown';
  const f = (tempMeanC * 9) / 5 + 32;
  return f < DRIVER.idle.coldF ? 'cold' : f > DRIVER.idle.hotF ? 'hot' : 'mild';
}

const sum = (xs: readonly (IdleShare | undefined)[]): IdleShare =>
  xs.reduce<IdleShare>((a, x) => ({ measuredS: a.measuredS + (x?.measuredS ?? 0), onS: a.onS + (x?.onS ?? 0) }), { measuredS: 0, onS: 0 });

export interface ShareFound { share: number; from: 'placeAndWeather' | 'place' | 'all' }

/** The running share (0–1) before the dash factor. Quick stops count as running. Null: too little measured anywhere. */
export function idleShare(stats: Pick<IdleStats, 'cells'>, place: StopPlace, weather: WeatherBin): ShareFound | null {
  if (place === 'quick') return { share: 1, from: 'placeAndWeather' };
  const tries: [IdleShare, ShareFound['from']][] = [
    [sum([stats.cells[place]?.[weather]]), 'placeAndWeather'],
    [sum(Object.values(stats.cells[place] ?? {})), 'place'],
    [sum(Object.values(stats.cells).flatMap((c) => Object.values(c))), 'all'],
  ];
  const hit = tries.find(([s]) => s.measuredS >= DRIVER.idle.minMeasuredS);
  return hit ? { share: hit[0].onS / hit[0].measuredS, from: hit[1] } : null;
}

export function learnIdle(rows: readonly Row[], dash: readonly DashIdle[]): IdleStats {
  const cells: IdleStats['cells'] = {};
  for (const s of rows.flatMap((r) => r.stops)) {
    if (!(s.measuredS > 0)) continue;
    const place = (cells[s.place] ??= {});
    place[s.weather] = sum([place[s.weather], s]);
  }
  // only fill-up intervals the rows cover almost wholly can be compared
  let predicted = 0, seen = 0, used = 0;
  for (const i of dash) {
    const inside = rows.filter((r) => r.endTs > i.fromTs && r.startTs < i.toTs);
    const covered = inside.reduce((a, r) => a + Math.min(r.endTs, i.toTs) - Math.max(r.startTs, i.fromTs), 0);
    if (!(i.toTs > i.fromTs) || covered / (i.toTs - i.fromTs) < DRIVER.idle.intervalCover) continue;
    let p = 0;
    for (const s of inside.flatMap((r) => r.stops)) {
      const secs = Math.max(0, Math.min(s.endTs, i.toTs) - Math.max(s.startTs, i.fromTs)) / 1000;
      if (secs > 0) p += secs * (idleShare({ cells }, s.place, s.weather)?.share ?? 0);
    }
    if (p > 0) { predicted += p; seen += i.idleS; used++; }
  }
  const factor = predicted > 0 ? Math.min(DRIVER.idle.cMax, Math.max(DRIVER.idle.cMin, seen / predicted)) : 1;
  return { cells, dashFactor: factor, dashIntervals: used };
}
