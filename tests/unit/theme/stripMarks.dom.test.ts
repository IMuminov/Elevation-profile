// @vitest-environment jsdom
// Ink has no hue for climb and descent, so the G8 strip carries ▲ / ▼ on runs wide enough (design Part 9 step 6).
import type uPlot from 'uplot';
import { afterEach, describe, expect, it } from 'vitest';
import { drawGradeStrip, stripMarkRuns } from '../../../src/chart/gradePaint';

describe('stripMarkRuns', () => {
  it('joins soft and strong bins of one sign into a run and keeps runs at least minBins long', () => {
    expect(stripMarkRuns([1, 2, 2, 1, 0, -1, -2, null, -2], 3)).toEqual([{ from: 0, to: 4, up: true }]);
    expect(stripMarkRuns([1, 2, 2, 1, 0, -1, -2, null, -2], 2)).toEqual([{ from: 0, to: 4, up: true }, { from: 5, to: 7, up: false }]);
    expect(stripMarkRuns([0, 0, null], 1)).toEqual([]);
    expect(stripMarkRuns([], 1)).toEqual([]);
    expect(stripMarkRuns([-1], 0)).toEqual([{ from: 0, to: 1, up: false }]); // a minimum below one bin means one bin
  });
});

function fakePlot(): { u: uPlot; texts: string[] } {
  const texts: string[] = [];
  const ctx = {
    save() {}, restore() {}, fillRect() {}, fillStyle: '', font: '', textAlign: '', textBaseline: '',
    fillText(t: string) { texts.push(t); },
  };
  const u = { ctx, bbox: { left: 0, top: 0, width: 400, height: 100 }, scales: { x: { min: 0, max: 100 } } } as unknown as uPlot;
  return { u, texts };
}
// a long climb, then a long descent, then a short climb too narrow to mark
const xs = [0, 45, 45, 90, 90, 92, 92, 100];
const gs = [8, 8, -8, -8, 8, 8, 0, 0];
const root = document.documentElement;

afterEach(() => root.style.removeProperty('--grade-marks'));

describe('drawGradeStrip marks', () => {
  it('draws ▲ and ▼ when the scheme asks for marks (--grade-marks: 1)', () => {
    root.style.setProperty('--grade-marks', '1');
    const { u, texts } = fakePlot();
    drawGradeStrip(u, xs, gs);
    expect(texts).toEqual(['▲', '▼']);
  });
  it('draws none in a scheme with hues', () => {
    const { u, texts } = fakePlot();
    drawGradeStrip(u, xs, gs);
    expect(texts).toEqual([]);
  });
});
