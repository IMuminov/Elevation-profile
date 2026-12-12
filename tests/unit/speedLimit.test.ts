import { describe, expect, it } from 'vitest';
import { chunkRoute, edgeLimit, encodePolyline6, isOver, joinSpans, limitAt, parseTrace, signNumber, spanAt, speedNumber, traceBody } from '../../src/live/speedLimit';
import { decodePolyline6 } from '../../src/live/traceShape';
import { cumulativeDistances } from '../../src/util/geo';
import { readRouteLimits } from '../../src/live/speedLimitController';
import { signView } from '../../src/ui/speedLimitSign';
import type { LngLat, Route } from '../../src/types';

const MPH = 0.44704; // m/s

describe('encodePolyline6', () => {
  it("matches Google's polyline algorithm at 1e6 precision", () => {
    // the algorithm's documented example, with 6 decimals instead of 5
    expect(encodePolyline6([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]])).toBe('_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI');
  });
  it('sends an encoded line with the attributes the sign needs', () => {
    const b = JSON.parse(traceBody([[0, 0], [0.001, 0]])) as { shape_match: string; filters: { attributes: string[] } };
    expect(b.shape_match).toBe('walk_or_snap');
    expect(b.filters.attributes).toContain('edge.speed_limit');
    expect(b.filters.attributes).toContain('edge.truck_speed');
    expect(b.filters.attributes).toEqual(expect.arrayContaining(['shape', 'matched.edge_index', 'matched.distance_along_edge']));
  });
});

describe('chunkRoute', () => {
  // points every ~111 m along the equator
  const line: LngLat[] = Array.from({ length: 101 }, (_, i) => [i * 0.001, 0]);
  it('one piece when short', () => expect(chunkRoute(line, 1e9, 1000)).toEqual([{ start: 0, coords: line }]));
  it('splits by distance and by point count; pieces share their ends', () => {
    const byM = chunkRoute(line, 2_000, 1000);
    expect(byM.length).toBeGreaterThan(4);
    for (let i = 1; i < byM.length; i++) expect(byM[i]!.start).toBe(byM[i - 1]!.start + byM[i - 1]!.coords.length - 1);
    expect(byM.at(-1)!.start + byM.at(-1)!.coords.length).toBe(101);
    expect(chunkRoute(line, 1e9, 30).every((p) => p.coords.length <= 30)).toBe(true);
  });
  it('nothing to send for fewer than two points', () => expect(chunkRoute([[0, 0]])).toEqual([]));
  it('by default every piece stays under the public server\'s 200 km cap', () => {
    // ~900 km in points every ~1.1 km
    const long: LngLat[] = Array.from({ length: 810 }, (_, i) => [i * 0.01, 0]);
    const pieces = chunkRoute(long);
    expect(pieces.length).toBeGreaterThanOrEqual(5);
    for (const p of pieces) {
      const km = (p.coords.at(-1)![0] - p.coords[0]![0]) * 111.32;
      expect(km).toBeLessThan(200);
    }
  });
});

describe('parseTrace / joinSpans', () => {
  const d = [0, 100, 200, 300, 400, 500];
  it('maps edges to distances, skips unknown limits and joins equal neighbours', () => {
    const json = { edges: [
      { speed_limit: 105, begin_shape_index: 0, end_shape_index: 1 },
      { speed_limit: 105, begin_shape_index: 1, end_shape_index: 2 },
      { begin_shape_index: 2, end_shape_index: 3 },
      { speed_limit: 89, begin_shape_index: 3, end_shape_index: 9 },
      { speed_limit: 999, begin_shape_index: 4, end_shape_index: 5 },
    ] };
    expect(parseTrace(json, d)).toEqual([{ fromM: 0, toM: 200, kmh: 105 }, { fromM: 300, toM: 500, kmh: 89 }]);
  });
  it('a lower truck limit (maxspeed:hgv) wins and is marked; a higher or missing one does not', () => {
    // California I-5: 70 mph posted, trucks 55 (Valhalla: speed_limit 113, truck_speed 89)
    expect(edgeLimit(113, 89)).toEqual({ kmh: 89, truck: true });
    expect(edgeLimit(105, undefined)).toEqual({ kmh: 105, truck: false });
    expect(edgeLimit(89, 105)).toEqual({ kmh: 89, truck: false });
    expect(edgeLimit(undefined, 97)).toEqual({ kmh: 97, truck: true });
    expect(edgeLimit(0, 999)).toBeNull();
    const json = { edges: [
      { speed_limit: 113, truck_speed: 89, begin_shape_index: 0, end_shape_index: 1 },
      { speed_limit: 113, truck_speed: 89, begin_shape_index: 1, end_shape_index: 2 },
      { speed_limit: 89, begin_shape_index: 2, end_shape_index: 3 },
    ] };
    expect(parseTrace(json, d)).toEqual([{ fromM: 0, toM: 200, kmh: 89, truck: true }, { fromM: 200, toM: 300, kmh: 89 }]);
  });
  it('places edges by the answer\'s own shape when Valhalla snapped the line (more points than were sent)', () => {
    // sent: 3 points 0, ~111, ~222 m; answer: the same road in 5 points (~55.6 m apart); the limit changes at ~111 m
    const sent: LngLat[] = [[0, 0], [0.001, 0], [0.002, 0]];
    const dSent = cumulativeDistances(sent);
    const shape: LngLat[] = [0, 0.0005, 0.001, 0.0015, 0.002].map((x) => [x, 0]);
    const json = {
      shape: encodePolyline6(shape),
      edges: [{ speed_limit: 72, begin_shape_index: 0, end_shape_index: 2 }, { speed_limit: 56, begin_shape_index: 2, end_shape_index: 4 }],
      matched_points: [{ type: 'matched', edge_index: 0, distance_along_edge: 0 }, { type: 'matched', edge_index: 1, distance_along_edge: 0 },
        { type: 'matched', edge_index: 1, distance_along_edge: 1 }],
    };
    const spans = parseTrace(json, dSent);
    expect(spans).toHaveLength(2);
    expect(spans[0]!.toM).toBeCloseTo(dSent[1]!, 3);
    expect(spans[1]!.fromM).toBeCloseTo(dSent[1]!, 3);
    expect(spans[1]!.toM).toBeCloseTo(dSent[2]!, 3);
    // read against the sent points, edge 1 would start at index 2 (the route's end) and the change would come ~111 m late
  });
  it('decodes polyline6', () => {
    const line: LngLat[] = [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]];
    expect(decodePolyline6(encodePolyline6(line))).toEqual(line);
  });
  it('bad answers give nothing', () => {
    expect(parseTrace(null, d)).toEqual([]);
    expect(parseTrace({ edges: 'x' }, d)).toEqual([]);
  });
  it('joins pieces across their shared point', () => {
    expect(joinSpans([[{ fromM: 0, toM: 100, kmh: 105 }], [{ fromM: 100, toM: 300, kmh: 105 }, { fromM: 300, toM: 400, kmh: 89 }]]))
      .toEqual([{ fromM: 0, toM: 300, kmh: 105 }, { fromM: 300, toM: 400, kmh: 89 }]);
  });
});

describe('limitAt', () => {
  const spans = [{ fromM: 0, toM: 1000, kmh: 105 }, { fromM: 2000, toM: 3000, kmh: 89 }];
  it('finds the span; keeps the last one for a short gap; null past it or before the first', () => {
    expect(limitAt(spans, 500)).toBe(105);
    expect(limitAt(spans, 1200, 300)).toBe(105);
    expect(limitAt(spans, 1500, 300)).toBeNull();
    expect(limitAt(spans, 2500)).toBe(89);
    expect(limitAt([{ fromM: 100, toM: 200, kmh: 50 }], 50)).toBeNull();
    expect(spanAt([{ fromM: 0, toM: 100, kmh: 89, truck: true }], 50)).toEqual({ fromM: 0, toM: 100, kmh: 89, truck: true });
  });
});

describe('signNumber / isOver', () => {
  it('posted mph from km/h (OSM stores 65 mph as 105)', () => {
    expect([105, 113, 121, 89, 40, 24].map((k) => signNumber(k, 'imperial'))).toEqual([65, 70, 75, 55, 25, 15]);
    expect(signNumber(100, 'metric')).toBe(100);
  });
  it('over only past the tolerance', () => {
    expect(isOver(65 * MPH, 105, 'imperial', 1)).toBe(false);
    expect(isOver(66 * MPH, 105, 'imperial', 1)).toBe(false);
    expect(isOver(66.5 * MPH, 105, 'imperial', 1)).toBe(true);
    expect(isOver(null, 105, 'imperial')).toBe(false);
    expect(isOver(110 / 3.6, 100, 'metric', 1)).toBe(true);
  });
  it('current speed in the sign\'s unit', () => {
    expect(speedNumber(62.4 * MPH, 'imperial')).toBe(62);
    expect(speedNumber(100 / 3.6, 'metric')).toBe(100);
    expect(speedNumber(-0.1, 'imperial')).toBe(0);
    expect(speedNumber(null, 'imperial')).toBeNull();
  });
});

describe('readRouteLimits', () => {
  const coords: LngLat[] = Array.from({ length: 50 }, (_, i) => [i * 0.01, 0]);
  const route = { coordinates: coords, distance: 0, duration: 0, provider: 'valhalla' } as Route;
  it('asks once per piece and joins the answers', async () => {
    let calls = 0;
    const spans = await readRouteLimits(route, () => { calls++; return Promise.resolve({ edges: [{ speed_limit: 105, begin_shape_index: 0, end_shape_index: 99_999 }] }); }, new AbortController().signal);
    expect(calls).toBe(1);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.toM).toBeGreaterThan(50_000);
  });
  it('throws only when nothing at all came back', async () => {
    await expect(readRouteLimits(route, () => Promise.reject(new Error('down')), new AbortController().signal)).rejects.toThrow();
  });
});

describe('signView', () => {
  const route = {};
  const base = {
    liveMode: 'gps' as const, units: 'imperial' as const, speedMps: 60 * MPH, routes: [route] as unknown as Route[], activeRouteIndex: 0,
    progress: { distanceAlong: 500, offsetMeters: 0, segmentIndex: 0, offRoute: false, snapped: [0, 0] as LngLat },
    speedLimits: { route, spans: [{ fromM: 0, toM: 1000, kmh: 105 }], status: 'ready' as const },
  };
  it('shows the posted number, black under the limit, red over it', () => {
    expect(signView(base)).toEqual({ kind: 'limit', number: 65, truck: false, unit: 'mph', over: false, speed: 60 });
    expect(signView({ ...base, speedMps: 72 * MPH })).toMatchObject({ over: true, speed: 72 });
  });
  it('the truck limit, and over it, where the road has one', () => {
    const truck = { ...base, speedLimits: { ...base.speedLimits, spans: [{ fromM: 0, toM: 1000, kmh: 89, truck: true }] } };
    expect(signView(truck)).toEqual({ kind: 'limit', number: 55, truck: true, unit: 'mph', over: true, speed: 60 });
  });
  it('the current speed shows with an unknown limit too', () => {
    expect(signView({ ...base, speedLimits: null })).toMatchObject({ kind: 'unknown', speed: 60, unit: 'mph' });
    expect(signView({ ...base, progress: null, speedMps: null })).toMatchObject({ kind: 'unknown', speed: null });
  });
  it('hidden only when not driving', () => expect(signView({ ...base, liveMode: 'off' })).toBeNull());
  it('a question mark, with the reason, whenever the limit is not known', () => {
    const why = (s: Parameters<typeof signView>[0]): unknown => { const v = signView(s); return v?.kind === 'unknown' ? v.why : v; };
    expect(why({ ...base, progress: null })).toBe('no GPS');
    expect(why({ ...base, progress: { ...base.progress, offRoute: true } })).toBe('off route');
    expect(why({ ...base, speedLimits: null })).toBe('loading');
    expect(why({ ...base, speedLimits: { ...base.speedLimits, status: 'loading' } })).toBe('loading');
    expect(why({ ...base, speedLimits: { ...base.speedLimits, route: {} } })).toBe('loading');
    expect(why({ ...base, speedLimits: { ...base.speedLimits, spans: [], status: 'failed' } })).toBe('failed');
    expect(why({ ...base, progress: { ...base.progress, distanceAlong: 5000 } })).toBe('no data');
  });
});
