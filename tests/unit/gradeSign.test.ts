import { describe, expect, it } from 'vitest';
import { gradeText, gradeView } from '../../src/ui/gradeSign';
import type { Lookahead } from '../../src/live/lookahead';
import type { LngLat } from '../../src/types';
import { displaySpeed } from '../../src/util/units';

const MPH = 0.44704; // m/s
const look = (currentGrade: number): Lookahead => ({ currentGrade }) as Lookahead;

describe('gradeText', () => {
  it('one decimal under 10 %, whole percent from 10; never signed', () => {
    expect([6.34, -6.34, 0, 9.94, 9.96, -12.4, 14.6].map(gradeText)).toEqual(['6.3', '6.3', '0.0', '9.9', '10', '12', '15']);
  });
});

describe('displaySpeed', () => {
  it('rounded in the sign\'s unit', () => {
    expect(displaySpeed(62.4 * MPH, 'imperial')).toBe(62);
    expect(displaySpeed(100 / 3.6, 'metric')).toBe(100);
    expect(displaySpeed(-0.1, 'imperial')).toBe(0);
    expect(displaySpeed(null, 'imperial')).toBeNull();
  });
});

describe('gradeView', () => {
  const base = {
    liveMode: 'gps' as const, units: 'imperial' as const, speedMps: 60 * MPH, lookahead: look(6.34),
    progress: { distanceAlong: 500, offsetMeters: 0, segmentIndex: 0, offRoute: false, snapped: [0, 0] as LngLat },
  };
  it('uphill, downhill and level, with the current speed', () => {
    expect(gradeView(base)).toEqual({ kind: 'grade', grade: '6.3', dir: 'up', unit: 'mph', speed: 60 });
    expect(gradeView({ ...base, lookahead: look(-4.04) })).toMatchObject({ grade: '4.0', dir: 'down' });
    expect(gradeView({ ...base, lookahead: look(0.3) })).toMatchObject({ grade: '0.3', dir: 'level' });
    expect(gradeView({ ...base, lookahead: look(-11.2), units: 'metric', speedMps: 100 / 3.6 })).toMatchObject({ grade: '11', dir: 'down', unit: 'km/h', speed: 100 });
  });
  it('hidden only when not driving', () => expect(gradeView({ ...base, liveMode: 'off' })).toBeNull());
  it('a dash with the reason when the grade is not known; the speed still shows', () => {
    const why = (s: Parameters<typeof gradeView>[0]): unknown => { const v = gradeView(s); return v?.kind === 'unknown' ? v.why : v; };
    expect(why({ ...base, progress: null })).toBe('no GPS');
    expect(why({ ...base, progress: { ...base.progress, offRoute: true } })).toBe('off route');
    expect(why({ ...base, lookahead: null })).toBe('no elevation');
    expect(why({ ...base, lookahead: look(NaN) })).toBe('no elevation');
    expect(gradeView({ ...base, lookahead: null })).toMatchObject({ speed: 60, unit: 'mph' });
  });
});
