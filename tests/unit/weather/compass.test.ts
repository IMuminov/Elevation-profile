// The live compass's math: headings from the orientation sensor, smoothing the short way round, the wind's side.
import { describe, expect, it } from 'vitest';
import { headingOf, needsCalibration, smoothAngle, windRelative, windSideText } from '../../../src/weather/compass';

const flat = (alpha: number) => ({ alpha, beta: 0, gamma: 0, absolute: true });

describe('headingOf', () => {
  it('iPhone/iPad: the heading Safari gives, plus the screen turn', () => {
    expect(headingOf({ alpha: 10, beta: 0, gamma: 0, absolute: false, webkitCompassHeading: 120, webkitCompassAccuracy: 10 }, 0)).toEqual({ deg: 120, accuracyDeg: 10 });
    expect(headingOf({ alpha: null, beta: null, gamma: null, absolute: false, webkitCompassHeading: 300 }, 90)!.deg).toBe(30);
  });
  it('Android, lying flat: 360 − alpha', () => {
    expect(headingOf(flat(0), 0)!.deg).toBe(0);
    expect(headingOf(flat(90), 0)!.deg).toBe(270);
    expect(headingOf(flat(270), 0)!.deg).toBe(90);
  });
  it('held upright facing the same way gives the same heading', () => {
    for (const alpha of [0, 45, 200]) {
      const up = headingOf({ alpha, beta: 90, gamma: 0, absolute: true }, 0)!.deg;
      expect(Math.abs(((up - (360 - alpha) + 540) % 360) - 180)).toBeLessThan(1e-6);
    }
  });
  it('no absolute reading and no iOS heading: none', () => {
    expect(headingOf({ alpha: 50, beta: 0, gamma: 0, absolute: false }, 0)).toBeNull();
    expect(headingOf({ alpha: null, beta: 0, gamma: 0, absolute: true }, 0)).toBeNull();
  });
});

describe('smoothAngle', () => {
  it('starts at the first reading', () => expect(smoothAngle(null, 370, 0.25)).toBe(10));
  it('goes the short way through north', () => {
    expect(smoothAngle(350, 10, 0.5)).toBe(0);
    expect(smoothAngle(10, 350, 0.5)).toBe(0);
    expect(smoothAngle(0, 90, 0.25)).toBe(22.5);
  });
});

describe('wind against the phone', () => {
  it('relative bearing', () => {
    expect(windRelative(0, 0)).toBe(0);
    expect(windRelative(90, 0)).toBe(90);
    expect(windRelative(10, 350)).toBe(20);
  });
  it('plain words', () => {
    expect(windSideText(0, 0)).toBe('Wind straight ahead');
    expect(windSideText(90, 0)).toBe('Wind from the right');
    expect(windSideText(270, 0)).toBe('Wind from the left');
    expect(windSideText(180, 0)).toBe('Wind straight from behind');
    expect(windSideText(315, 0)).toBe('Wind from ahead, left');
    expect(windSideText(0, 180)).toBe('Wind straight from behind');
  });
  it('calibration', () => {
    expect(needsCalibration({ deg: 0, accuracyDeg: -1 }, 25)).toBe(true);
    expect(needsCalibration({ deg: 0, accuracyDeg: 40 }, 25)).toBe(true);
    expect(needsCalibration({ deg: 0, accuracyDeg: 10 }, 25)).toBe(false);
    expect(needsCalibration({ deg: 0, accuracyDeg: null }, 25)).toBe(false);
  });
});
