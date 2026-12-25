// What the habits add to fuel: the hours stopped by place, and the gallons idled in them. This replaces the generic
// idle per mile for a load; it is never added to it. The moving fuel stays with the simulator (at the cruise speed). Pure.
import { idleShare } from './idle';
import type { IdleStats, StopPlace, WeatherBin } from './types';

export interface PlaceIdle { place: StopPlace; stoppedS: number; /** Null: not learned yet. */ idleS: number | null }
export interface IdlePlan {
  places: PlaceIdle[]; stoppedS: number;
  /** Over the places whose share is learned; `complete` false: some are not. */ idleS: number; gallons: number; complete: boolean;
}

export function idlePlan(stopped: Partial<Record<StopPlace, number>>, idle: IdleStats, weather: WeatherBin, galPerH: number): IdlePlan {
  const places = Object.entries(stopped).filter(([, s]) => s > 0).map(([k, stoppedS]): PlaceIdle => {
    const place = k as StopPlace;
    const share = idleShare(idle, place, weather)?.share;
    return { place, stoppedS, idleS: share === undefined ? null : stoppedS * Math.min(1, share * (place === 'quick' ? 1 : idle.dashFactor)) };
  });
  const idleS = places.reduce((a, p) => a + (p.idleS ?? 0), 0);
  return {
    places, stoppedS: places.reduce((a, p) => a + p.stoppedS, 0), idleS, gallons: (idleS / 3600) * galPerH,
    complete: places.every((p) => p.idleS !== null),
  };
}
