import { describe, expect, it } from 'vitest';
import type { LngLat } from '../../src/types';
import { haversine } from '../../src/util/geo';
import {
  indexAtDistance,
  nearestPointOnPolyline,
  pointAtDistance,
  resampleLine,
} from '../../src/util/polyline';

const line: LngLat[] = [
  [-100, 40],
  [-99.9, 40],
  [-99.9, 40.1],
];

describe('resampleLine', () => {
  it('spaces points by step and includes the last point', () => {
    const { d, pts } = resampleLine(line, 1000);
    for (let i = 1; i < d.length - 1; i++) expect(d[i]! - d[i - 1]!).toBeCloseTo(1000, 6);
    expect(pts[pts.length - 1]).toEqual([-99.9, 40.1]);
    expect(d[d.length - 1]).toBeGreaterThan(d[d.length - 2]!);
    const total = haversine(line[0]!, line[1]!) + haversine(line[1]!, line[2]!);
    expect(d[d.length - 1]).toBeCloseTo(total, 3);
    expect(pts[0]).toEqual(line[0]);
  });
  it('handles zero-length segments', () => {
    const { d } = resampleLine(
      [
        [0, 0],
        [0, 0],
        [0, 0.01],
        [0, 0.01],
      ],
      200,
    );
    expect(d[0]).toBe(0);
    expect(d.every((v, i) => i === 0 || v > d[i - 1]!)).toBe(true);
  });
  it('throws on single coordinate or all-identical coordinates', () => {
    expect(() => resampleLine([[0, 0]], 10)).toThrow();
    expect(() =>
      resampleLine(
        [
          [0, 0],
          [0, 0],
        ],
        10,
      ),
    ).toThrow();
  });
  it('does not duplicate the last point when it falls exactly on a step', () => {
    const len = haversine([0, 0], [0, 0.01]);
    const { d } = resampleLine(
      [
        [0, 0],
        [0, 0.01],
      ],
      len / 4,
    );
    expect(d.length).toBe(5);
  });
});

describe('nearestPointOnPolyline', () => {
  const pts: LngLat[] = [
    [0, 0],
    [0.01, 0],
    [0.02, 0],
    [0.02, 0.01],
  ];
  it('projects within a segment', () => {
    const r = nearestPointOnPolyline(pts, [0.005, 0.0005]);
    expect(r.index).toBe(0);
    expect(r.t).toBeCloseTo(0.5, 2);
    expect(r.offset).toBeCloseTo(0.0005 * 111195, -1);
  });
  it('clamps to endpoints', () => {
    const r = nearestPointOnPolyline(pts, [-0.01, 0]);
    expect(r.index).toBe(0);
    expect(r.t).toBe(0);
    expect(r.point).toEqual([0, 0]);
  });
  it('respects the search window', () => {
    const r = nearestPointOnPolyline(pts, [0.005, 0], 2, 3);
    expect(r.index).toBe(2);
    expect(r.t).toBe(0);
  });
  it('handles a single-point window', () => {
    const r = nearestPointOnPolyline(pts, [0.005, 0], 1, 1);
    expect(r.index).toBe(1);
  });
});

describe('distance lookup', () => {
  const d = Float64Array.from([0, 10, 20, 30]);
  const pts: LngLat[] = [
    [0, 0],
    [10, 0],
    [20, 0],
    [30, 0],
  ];
  it('indexAtDistance', () => {
    expect(indexAtDistance(d, -5)).toBe(0);
    expect(indexAtDistance(d, 0)).toBe(0);
    expect(indexAtDistance(d, 15)).toBe(1);
    expect(indexAtDistance(d, 20)).toBe(2);
    expect(indexAtDistance(d, 99)).toBe(3);
  });
  it('pointAtDistance', () => {
    expect(pointAtDistance(d, pts, 15)).toEqual([15, 0]);
    expect(pointAtDistance(d, pts, 99)).toEqual([30, 0]);
    expect(pointAtDistance(d, pts, -1)).toEqual([0, 0]);
  });
});
