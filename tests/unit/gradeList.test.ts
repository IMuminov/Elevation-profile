import { beforeAll, describe, expect, it } from 'vitest';
import type { HillForecast } from '../../src/truck/simulation/hills';
import { elevationFigures, gradeRows } from '../../src/profile/gradeList';
import type { LngLat, Profile } from '../../src/types';
import { sparkPath } from '../../src/ui/routeCard';
import { EAST, makeProfile } from './liveHelpers';

const x = (m: number): LngLat => [-100 + EAST(m), 40];

describe('the Elevation view as text', () => {
  let p: Profile;
  beforeAll(async () => {
    // flat for 10 km, a 6% climb for 5 km, flat, then a 6% descent for 5 km (made-up terrain)
    const coords = Array.from({ length: 61 }, (_, i) => x(i * 500));
    const elev = (d: number): number => {
      if (d < 10_000) return 200;
      if (d < 15_000) return 200 + (d - 10_000) * 0.06;
      if (d < 20_000) return 500;
      if (d < 25_000) return 500 - (d - 20_000) * 0.06;
      return 200;
    };
    p = await makeProfile(coords, elev);
  });

  it('four figures: climb, descent, highest point and the steepest grade, with where', () => {
    const f = elevationFigures(p, 'imperial');
    expect(f.map((v) => v.label)).toEqual(['Total climb', 'Total descent', 'Highest point', 'Steepest']);
    expect(f[0]!.value).toMatch(/^▲ [\d,]+ ft$/);
    expect(f[1]!.value).toMatch(/^▼ [\d,]+ ft$/);
    expect(f[2]!.sub).toMatch(/^at mi \d+$/);
    expect(f[3]!.value).toMatch(/^[▲▼] \d+\.\d%$/);
    expect(f[2]!.at).toBeGreaterThan(9_000);
    expect(elevationFigures(p, 'metric')[2]!.sub).toMatch(/^at km \d+$/);
  });

  it('one row per steep grade in driving order, climbs and descents named', () => {
    const rows = gradeRows(p, 'imperial');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows[0]!.title).toMatch(/% climb$/);
    expect(rows[rows.length - 1]!.title).toMatch(/% descent$/);
    expect(rows[0]!.startD).toBeLessThan(rows[rows.length - 1]!.startD);
    expect(rows[0]!.where).toMatch(/mi · at mi \d+$/);
    expect(rows[0]!.detail).toMatch(/ft → [\d,]+ ft$/);
    for (const r of rows) expect(`${r.title} ${r.where} ${r.detail}`).not.toMatch(/NaN|undefined|null/);
  });

  it("uses the truck model's hills when it has them: extra fuel and the lowest speed on a climb", () => {
    const hill = {
      startM: 10_000, endM: 15_000, lengthM: 5000, gradePct: 6, elevationDeltaM: 300, fuelGal: 3.4, flatFuelGal: 1.2, minimumMps: 20,
    } as unknown as HillForecast;
    const [r] = gradeRows(p, 'imperial', [hill]);
    expect(r!.title).toBe('6.0% climb');
    expect(r!.detail).toContain('+2.2 gal');
    expect(r!.detail).toMatch(/down to \d+ mph/);
    expect(gradeRows(p, 'imperial', [])).toEqual(gradeRows(p, 'imperial'));
  });

  it('the small preview line stays inside its box and closes', () => {
    const d = sparkPath(p);
    expect(d.startsWith('M0.0 ')).toBe(true);
    expect(d.endsWith('L100 32L0 32Z')).toBe(true);
    const ys = [...d.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...ys)).toBeLessThanOrEqual(32);
    expect(sparkPath({ ...p, points: [] })).toBe('');
  });
});
