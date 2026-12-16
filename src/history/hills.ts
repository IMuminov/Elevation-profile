import { findSteepSections } from '../profile/grades';
import type { TruckTerrain } from '../truck/terrain/types';
import type { RouteSimulation } from '../truck/simulation/types';
import { simAt } from '../truck/simulation/lookup';

export interface HillForecast {
  startM: number;
  endM: number;
  lengthM: number;
  gradePct: number;
  elevationDeltaM: number;
  flatFuelGal?: number;
  fuelGal: number;
  timeS: number;
  entryMps: number;
  minimumMps: number;
  exitMps: number;
}

/** Only complete, well-covered sections of the cleaned sustainable-grade grid. */
export function hillForecasts(terrain: TruckTerrain, sim: RouteSimulation): HillForecast[] {
  if (sim.status !== 'complete') return [];
  const grade = Float64Array.from(terrain.sustainedGrade, (g, i) =>
    terrain.quality[i] === 'reliable' || terrain.quality[i] === 'estimated' ? g * 100 : 0,
  );
  const sections = findSteepSections(terrain.distance, grade, terrain.elevation);
  const out: HillForecast[] = [];
  let cursor = 0;
  for (const s of sections) {
    if (!(s.endD > s.startD) || !Number.isFinite(s.gain)) continue;
    let valid = true;
    const a = simAt(sim, s.startD),
      b = simAt(sim, s.endD);
    if (!a || !b || a.clamped || b.clamped) continue;
    let minimumMps = Math.min(a.speedMps, b.speedMps);
    while (cursor < terrain.distance.length && terrain.distance[cursor]! < s.startD) cursor++;
    for (let i = cursor; i < terrain.distance.length; i++) {
      const d = terrain.distance[i]!;
      if (d > s.endD) break;
      if (terrain.quality[i] === 'low' || terrain.quality[i] === 'unavailable') {
        valid = false;
        break;
      }
      const point = simAt(sim, d);
      if (point) minimumMps = Math.min(minimumMps, point.speedMps);
    }
    if (!valid) continue;
    out.push({
      startM: s.startD,
      endM: s.endD,
      lengthM: s.endD - s.startD,
      gradePct: s.avgGrade,
      elevationDeltaM: s.gain,
      fuelGal: Math.max(0, b.fuelGal - a.fuelGal),
      timeS: b.timeS - a.timeS,
      entryMps: a.speedMps,
      minimumMps,
      exitMps: b.speedMps,
    });
  }
  return out;
}
