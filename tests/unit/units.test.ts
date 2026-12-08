import { describe, expect, it } from 'vitest';
import {
  M_PER_FT,
  M_PER_MI,
  formatDistance,
  formatElevation,
  formatGrade,
  fromDisplayDistance,
  toDisplayDistance,
  toDisplayElevation,
} from '../../src/util/units';

describe('units', () => {
  it('converts', () => {
    expect(toDisplayElevation(M_PER_FT * 100, 'imperial')).toBeCloseTo(100);
    expect(toDisplayElevation(100, 'metric')).toBe(100);
    expect(toDisplayDistance(M_PER_MI * 5, 'imperial')).toBeCloseTo(5);
    expect(toDisplayDistance(5000, 'metric')).toBe(5);
    expect(fromDisplayDistance(2, 'imperial')).toBeCloseTo(2 * M_PER_MI);
    expect(fromDisplayDistance(2, 'metric')).toBe(2000);
  });
  it('formats elevation', () => {
    expect(formatElevation(376, 'metric')).toBe('376 m');
    expect(formatElevation(376.2, 'imperial')).toBe('1,234 ft');
  });
  it('formats distance with adaptive decimals', () => {
    expect(formatDistance(M_PER_MI * 12.34, 'imperial')).toBe('12.3 mi');
    expect(formatDistance(19800, 'metric')).toBe('19.8 km');
    expect(formatDistance(M_PER_MI * 250.4, 'imperial')).toBe('250 mi');
  });
  it('formats grade with sign', () => {
    expect(formatGrade(5.24)).toBe('+5.2 %');
    expect(formatGrade(-3)).toBe('-3.0 %');
    expect(formatGrade(0)).toBe('+0.0 %');
  });
});

import { formatSignedGrade, gradeDirection } from '../../src/util/units';
describe('formatSignedGrade', () => {
  it('signs, rounds to one decimal and keeps a constant width', () => {
    expect(formatSignedGrade(2.44)).toBe('+2.4%');
    expect(formatSignedGrade(-3.06)).toBe('−3.1%');
    expect(formatSignedGrade(-0.04)).toBe(' 0.0%');
    expect(formatSignedGrade(0)).toHaveLength(formatSignedGrade(1.2).length);
    expect(gradeDirection(0.6)).toBe('up');
    expect(gradeDirection(-0.6)).toBe('down');
    expect(gradeDirection(0.2)).toBe('level');
  });
});
