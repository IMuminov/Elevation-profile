// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { gradeStripBins, signedGradeClass } from '../../src/profile/gradeStrip';
import { gradeClassColors, inkOn, signedGradeColor, signedGradeVar } from '../../src/ui/gradeTokens';

describe('signedGradeClass (G8)', () => {
  it('flat under 2 %, soft up to 6 %, strong from there; the sign says climb or descent', () => {
    expect([0, 1.9, -1.9, 2, 5.9, 6, 12, -2, -6, -15].map((g) => signedGradeClass(g))).toEqual([0, 0, 0, 1, 1, 2, 2, -1, -2, -2]);
    expect(signedGradeClass(Number.NaN)).toBe(0);
    expect(signedGradeClass(3, 1, 3)).toBe(2);
  });
});

describe('gradeStripBins', () => {
  it('each bin takes the length-weighted mean grade under it, so a short spike does not show', () => {
    // 0–10 flat, 10–11 a 12 % spike, 11–20 flat: one bin over 0–20 stays flat
    const xs = [0, 10, 10, 11, 11, 20];
    const g = [0, 0, 12, 12, 0, 0];
    expect(gradeStripBins(xs, g, 0, 20, 1)).toEqual([0]);
    // two bins: a climb then a descent
    expect(gradeStripBins([0, 5, 10], [8, 8, -8], 0, 10, 2)).toEqual([2, 0]);
    expect(gradeStripBins([0, 10], [-4, -4], 0, 10, 2)).toEqual([-1, -1]);
  });
  it('a bin with no profile under it is null; bad input gives nothing', () => {
    expect(gradeStripBins([0, 5], [3, 3], 0, 10, 2)).toEqual([1, null]);
    expect(gradeStripBins([0, 5], [3, 3], 0, 10, 0)).toEqual([]);
    expect(gradeStripBins([0, 5], [3, 3], 5, 5, 2)).toEqual([]);
  });
});

describe('grade tokens', () => {
  it('read the theme, falling back to Paper when the stylesheet is not loaded', () => {
    expect(gradeClassColors()).toEqual(['#2e7d32', '#9ccc65', '#fbc02d', '#f57c00', '#c62828']);
    document.documentElement.style.setProperty('--grade-climb', '#123456');
    expect(signedGradeColor(2)).toBe('#123456');
    expect(signedGradeColor(-2)).toBe('#1f5fbf');
    expect(signedGradeVar(0)).toBe('var(--grade-flat, #d6d0c2)');
  });
  it('inkOn picks the text colour that contrasts more', () => {
    expect(inkOn('#2e7d32')).toBe('#ffffff');
    expect(inkOn('#c62828')).toBe('#ffffff');
    expect(inkOn('#fbc02d')).toBe('#1b1f24');
    expect(inkOn('#9ccc65')).toBe('#1b1f24');
    expect(inkOn('not a colour')).toBe('#1b1f24');
  });
});
