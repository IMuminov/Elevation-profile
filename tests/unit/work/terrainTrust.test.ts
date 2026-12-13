// @vitest-environment jsdom
// The terrain of a trip is believed only where it can be: samples the terrain builder marked untrusted are left out of
// the climb, steepest grade and grade miles; a recorded climb no road has is shown as "—" and left out of the week; parked
// GPS drift without a speed is not driving. Everything made up.
import { describe, expect, it } from 'vitest';
import { TRIP, WORK } from '../../../src/config';
import { buildSteps, isMoving } from '../../../src/trip/steps';
import type { TrackTerrainOf } from '../../../src/trip/tripModel';
import type { Step } from '../../../src/trip/steps';
import type { TrackPoint } from '../../../src/trip/types';
import type { TerrainQuality, TruckTerrain } from '../../../src/truck/terrain/types';
import { terrainOf, terrainProblem } from '../../../src/work/terrainOf';
import type { Trip, TripTerrain } from '../../../src/work/types';
import { weekRoad } from '../../../src/work/weatherOf';
import { roadRows, roadSection } from '../../../src/weeks-page/roadSection';
import { M_PER_MI } from '../../../src/util/units';
import { WORDS } from '../../../src/weeks-page/words';

/** `n` moving steps of 100 m a minute apart over a terrain sampled every 100 m, with the builder's quality per sample. */
function track(n: number, elev: (d: number) => number, quality: (d: number) => TerrainQuality): TrackTerrainOf {
  const steps: Step[] = Array.from({ length: n }, (_, i) => ({ t0: i * 60_000, t1: (i + 1) * 60_000, dt: 60, distM: 100, speedMps: 100 / 60, moving: true, driveM: 100, lng: i * 0.001, lat: 0 }));
  const stepD = Float64Array.from(steps, (_, i) => (i + 1) * 100);
  const distance = Float64Array.from({ length: n + 1 }, (_, k) => k * 100);
  const elevation = distance.map(elev);
  const fuelGrade = distance.map((d, k) => (k ? (elev(d) - elev(d - 100)) / 100 : 0));
  const terrain = { stepM: 100, distance, elevation, fuelGrade, responsiveGrade: fuelGrade, sustainedGrade: fuelGrade, quality: Array.from(distance, quality), windowsM: { responsiveM: 0, fuelM: 0, sustainedM: 0 }, coverage: {} } as unknown as TruckTerrain;
  return { steps, axis: { stepD, pts: [], d: [], lengthM: n * 100 }, terrain };
}

const gps = (climbM: number, descentM: number, miles: number, trustedShare: number | null = 1): TripTerrain =>
  ({ src: 'gps', climbM, descentM, maxElevM: 1000, minElevM: 0, steepestPct: 3, milesByGrade: [miles, 0, 0, 0, 0], trustedShare });
const terrainPlausible = (t: TripTerrain): boolean => terrainProblem(t) !== 'climb';

describe('untrusted DEM samples', () => {
  // a gentle 1 % climb with a 2 km stretch the builder marked 'low' where the elevation reads 900 m too low
  const elev = (d: number): number => d * 0.01 - (d > 2000 && d < 4000 ? 900 : 0);
  const low = (d: number): TerrainQuality => (d > 1800 && d < 4200 ? 'low' : 'reliable');

  it('add no climb, descent, steepest grade or grade miles', () => {
    const r = terrainOf([track(60, elev, low)], 0, 60 * 60_000)!.terrain;
    expect(r.climbM).toBeCloseTo(6000 * 0.01 - 2400 * 0.01, 6); // the 1 % climb outside the marked stretch only
    expect(r.descentM).toBe(0);
    expect(r.minElevM).toBeGreaterThanOrEqual(0);
    expect(r.steepestPct).toBeCloseTo(1, 6);
    expect(r.milesByGrade.reduce((a, x) => a + x, 0)).toBeCloseTo((61 - 23) * 100 / M_PER_MI, 6);
    expect(r.trustedShare).toBeCloseTo((61 - 23) / 61, 6);
  });

  it('trusted the same way, the bad stretch would have counted', () => {
    const r = terrainOf([track(60, elev, () => 'reliable')], 0, 60 * 60_000)!.terrain;
    expect(r.climbM).toBeGreaterThan(900);
    expect(r.steepestPct).toBeGreaterThan(100);
  });
});

describe('a climb no road has', () => {

  it('is not believed past maxClimbPerM of the distance plus one long pass; the planned route always is', () => {
    const { maxClimbPerM: per, climbAllowanceM: pass } = WORK.terrain;
    const limit = (mi: number): number => per * mi * M_PER_MI + pass;
    expect(terrainPlausible(gps(limit(100) * 0.99, 0, 100))).toBe(true);
    expect(terrainPlausible(gps(limit(100) * 1.01, 0, 100))).toBe(false);
    expect(terrainPlausible(gps(0, limit(100) * 1.01, 100))).toBe(false);
    expect(terrainPlausible(gps(0, 0, 0))).toBe(true);
    expect(terrainPlausible(gps(pass * 1.01, 0, 0))).toBe(false);
    // real roads: I-80 over Wyoming (≈ 18,400 ft over 440 mi); 10 mi straight up a 6 % grade
    expect(terrainPlausible(gps(5600, 6150, 440))).toBe(true);
    expect(terrainPlausible(gps(10 * M_PER_MI * 0.06, 0, 10))).toBe(true);
    // the screenshot's trip: 583,325 ft of climb, even over 3,000 miles
    expect(terrainPlausible(gps(177_800, 178_800, 3000))).toBe(false);
    expect(terrainPlausible({ ...gps(50_000, 50_000, 0), src: 'route' })).toBe(true);
  });

  it('too little of the track trusted: not shown either, with its own reason; a record from before the share was kept is judged on its climb', () => {
    const share = WORK.terrain.minTrustedShare;
    expect(terrainProblem(gps(1000, 1000, 500, share))).toBeNull();
    expect(terrainProblem(gps(1000, 1000, 500, share - 0.01))).toBe('coverage');
    expect(terrainProblem(gps(1000, 1000, 500, null))).toBeNull();
    expect(terrainProblem(gps(177_800, 178_800, 3000, 0.1))).toBe('climb');
    const partial = { terrain: gps(1000, 1000, 250, 0.17) } as Trip;
    expect(roadRows(partial).every((r) => r.value === '—')).toBe(true);
    const el = roadSection(partial, { d: [0, 1000], e: [0, 10], g: [0, 1] });
    expect(el.textContent).toContain(WORDS.terrainPartial);
    expect(el.querySelector('svg')).toBeNull();
    const miles = { loaded: null, gps: null, coverage: null };
    expect(weekRoad([{ ...partial, weather: null, miles }] as unknown as Trip[])).toBeNull();
  });

  it('shows every road figure as —, says why, draws no profile', () => {
    const bad = { terrain: gps(177_800, 178_800, 3000) } as Pick<Trip, 'terrain'>;
    expect(roadRows(bad).map((r) => r.value)).toEqual(['—', '—', '—', '—', '—']);
    expect(roadRows({ terrain: gps(1000, 1000, 500) }).map((r) => r.value)[0]).toBe('3,281 ft');
    const el = roadSection(bad as Trip, { d: [0, 1000], e: [0, 900], g: [0, 90] });
    expect(el.textContent).toContain(WORDS.terrainImplausible);
    expect(el.querySelector('svg')).toBeNull();
  });

  it('adds nothing to the week', () => {
    const miles = { loaded: null, gps: null, coverage: null };
    const trips = [{ terrain: gps(1000, 1000, 500), weather: null, miles }, { terrain: gps(177_800, 178_800, 3000), weather: null, miles }] as unknown as Trip[];
    expect(weekRoad(trips)).toMatchObject({ climbM: 1000, maxElevM: 1000, trips: 1 });
  });
});

describe('parked GPS drift', () => {
  const pt = (ts: number, lng: number, speedMps: number | null, hAccM: number | null = 5): TrackPoint =>
    ({ ts, lng, lat: 35, altM: null, speedMps, bearingDeg: null, hAccM, pressureHpa: null });
  const M_PER_DEG = 111_320 * Math.cos((35 * Math.PI) / 180);

  it('isMoving: the GPS speed when there is one; otherwise a stricter implied speed and a step longer than the accuracy', () => {
    expect(isMoving(TRIP.mode.movingMps, 0, 1, 50)).toBe(true);
    expect(isMoving(0, 30, 1, 5)).toBe(false);
    expect(isMoving(null, 2, 1, 0)).toBe(false); // 2 m/s of drift used to count as driving
    expect(isMoving(null, 8, 1, 10)).toBe(false); // faster than the bar, but inside the two fixes' accuracies
    expect(isMoving(null, 25, 1, 10)).toBe(true);
  });

  it('an hour parked with drift and no GPS speed drives no miles; a drive without speeds still does', () => {
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32 - 0.5);
    const parked = Array.from({ length: 3600 }, (_, i) => pt(i * 1000, -100 + (rnd() * 8) / M_PER_DEG, null));
    expect(buildSteps(parked).filter((s) => s.moving)).toHaveLength(0);
    const drive = Array.from({ length: 600 }, (_, i) => pt(i * 1000, -100 + (i * 25) / M_PER_DEG, null));
    const steps = buildSteps(drive);
    expect(steps.every((s) => s.moving)).toBe(true);
    expect(steps.reduce((a, s) => a + s.driveM, 0) / (599 * 25)).toBeCloseTo(1, 2);
  });
});
