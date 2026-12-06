// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { GpxError, parseGpx, toGpx } from '../../src/io/gpx';
import type { Route } from '../../src/types';

const wrap = (b: string) =>
  `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${b}</gpx>`;

describe('gpx', () => {
  it('parses trk with elevations and name', () => {
    const g = parseGpx(
      wrap(
        '<trk><name>Hill</name><trkseg><trkpt lat="40" lon="-100"><ele>10</ele></trkpt><trkpt lat="41" lon="-101"><ele>20</ele></trkpt></trkseg></trk>',
      ),
    );
    expect(g.name).toBe('Hill');
    expect(g.coordinates).toEqual([
      [-100, 40],
      [-101, 41],
    ]);
    expect(g.elevations).toEqual([10, 20]);
  });
  it('falls back to rte then wpt', () => {
    expect(
      parseGpx(wrap('<rte><rtept lat="1" lon="2"/><rtept lat="3" lon="4"/></rte>')).coordinates,
    ).toHaveLength(2);
    const w = parseGpx(wrap('<wpt lat="1" lon="2"/><wpt lat="3" lon="4"/>'));
    expect(w.coordinates).toHaveLength(2);
    expect(w.elevations).toBeNull();
  });
  it('throws friendly errors', () => {
    expect(() => parseGpx('<gpx><trk')).toThrow(GpxError);
    expect(() => parseGpx('<kml/>')).toThrow(GpxError);
    expect(() => parseGpx(wrap('<trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk>'))).toThrow(
      /at least 2/,
    );
  });
  it('exports and re-imports', () => {
    const route: Route = {
      coordinates: [
        [-100, 40],
        [-101, 41],
      ],
      distance: 1,
      duration: 1,
      provider: 'osrm',
    };
    const g = parseGpx(toGpx(route, null, 'A & B'));
    expect(g.name).toBe('A & B');
    expect(g.coordinates).toHaveLength(2);
  });
});
