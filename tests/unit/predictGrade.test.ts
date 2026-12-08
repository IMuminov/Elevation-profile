import { describe, expect, it } from 'vitest';
import { predictGrade } from '../../src/live/predictGrade';
import type { Profile, ProfilePoint, RouteProgress } from '../../src/types';

const MPH60 = 26.8224;
/** Synthetic profile with an explicit smoothed-grade series (25 m spacing). */
function profile(total: number, grade: (d: number) => number): Profile {
  const points: ProfilePoint[] = [];
  for (let d = 0; d <= total; d += 25) points.push({ d, lng: 0, lat: 0, eRaw: 0, e: 0, grade: grade(d) });
  return {
    points,
    step: 25,
    demZoom: 12,
    stats: {
      totalDistance: total,
      ascent: 0,
      descent: 0,
      minElev: 0,
      maxElev: 0,
      minElevAt: 0,
      maxElevAt: 0,
      maxGrade: 0,
      maxGradeAt: 0,
      minGrade: 0,
      minGradeAt: 0,
    },
    climbs: [],
    descents: [],
    steepSections: [],
  };
}
const at = (d: number, offRoute = false): RouteProgress => ({
  distanceAlong: d,
  offsetMeters: 0,
  segmentIndex: 0,
  offRoute,
  snapped: [0, 0],
});
const now = 1_000_000;

describe('predictGrade', () => {
  // flat until 1000 m, +5 % from 1000 m on (a known grade transition)
  const transition = profile(5000, (d) => (d < 1000 ? 0 : 5));

  it('projects 3 s ahead at 60 mph (≈ 264 ft) and reads the grade there, not here', () => {
    const r = predictGrade({ profile: transition, progress: at(950), speedMps: MPH60, fixTimestamp: now, now });
    expect(r.targetDistance! - 950).toBeCloseTo(80.467, 2);
    expect((r.targetDistance! - 950) / 0.3048).toBeCloseTo(264, 0);
    expect(r.grade).toBe(5); // current position is still flat
    const here = predictGrade({ profile: transition, progress: at(800), speedMps: MPH60, fixTimestamp: now, now });
    expect(here.grade).toBe(0); // 880 m is still before the transition
  });

  it('interpolates between profile points', () => {
    const ramp = profile(2000, (d) => d / 100); // grade = d/100 %
    const r = predictGrade({ profile: ramp, progress: at(500), speedMps: 10, fixTimestamp: now, now });
    expect(r.grade).toBeCloseTo(5.3, 6); // target 530 m
  });

  it('reports a constant downhill grade as negative', () => {
    const down = profile(5000, () => -3.1);
    const r = predictGrade({ profile: down, progress: at(1000), speedMps: MPH60, fixTimestamp: now, now });
    expect(r.grade).toBeCloseTo(-3.1, 6);
  });

  it('returns no value when stopped, stale, off route, without data, or past the route end', () => {
    const base = { profile: transition, progress: at(950), speedMps: MPH60, fixTimestamp: now, now };
    expect(predictGrade({ ...base, speedMps: 0 }).reason).toBe('stationary');
    expect(predictGrade({ ...base, speedMps: 1.5 }).reason).toBe('stationary');
    expect(predictGrade({ ...base, speedMps: null }).reason).toBe('stationary');
    expect(predictGrade({ ...base, fixTimestamp: now - 16_000 }).reason).toBe('stale');
    expect(predictGrade({ ...base, fixTimestamp: null }).reason).toBe('stale');
    expect(predictGrade({ ...base, progress: at(950, true) }).reason).toBe('off-route');
    expect(predictGrade({ ...base, progress: null }).reason).toBe('off-route');
    expect(predictGrade({ ...base, profile: null }).reason).toBe('no-data');
    expect(predictGrade({ ...base, progress: at(4950) }).reason).toBe('route-end');
    const gap = profile(5000, (d) => (d > 2000 && d < 3000 ? Number.NaN : 1));
    expect(predictGrade({ ...base, profile: gap, progress: at(2400) }).reason).toBe('no-data');
    for (const r of [predictGrade({ ...base, speedMps: 0 })]) expect(r.grade).toBeNull();
  });
});
