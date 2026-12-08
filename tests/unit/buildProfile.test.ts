// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { buildProfile } from '../../src/profile/buildProfile';
import type { LngLat, Route } from '../../src/types';
import { cumulativeDistances } from '../../src/util/geo';
import { createStore, defaultState } from '../../src/state/store';
import { startProfileController } from '../../src/profile/controller';

const route = (coords: LngLat[]): Route => ({
  coordinates: coords,
  distance: 0,
  duration: 0,
  provider: 'osrm',
});
const straight = (lenDeg: number, n = 50): LngLat[] =>
  Array.from({ length: n }, (_, i) => [-100 + (lenDeg * i) / (n - 1), 40]);

/** stub sampler: e = 100 + 0.05 * (distance from the start along the route) */
function rampSampler(start: LngLat) {
  return vi.fn(async (pts: LngLat[], _z: number, opts?: { onProgress?: (d: number, t: number) => void }) => {
    const cum = cumulativeDistances([start, ...pts]);
    opts?.onProgress?.(1, 1);
    return Float32Array.from(pts, (_, i) => 100 + 0.05 * cum[i + 1]!);
  });
}

describe('buildProfile', () => {
  it('produces ~5% grades and matching ascent for a ramp', async () => {
    const coords = straight(0.5);
    const sampler = rampSampler(coords[0]!);
    const progress: number[] = [];
    const p = await buildProfile(route(coords), { sampler, onProgress: (f) => progress.push(f) });
    const len = cumulativeDistances(coords).at(-1)!;
    expect(p.points[0]!.d).toBe(0);
    expect(p.points.at(-1)!.d).toBeCloseTo(len, 3);
    const mid = p.points[Math.floor(p.points.length / 2)]!;
    expect(mid.grade).toBeCloseTo(5, 1);
    expect(p.stats.ascent).toBeCloseTo(0.05 * len, -1);
    expect(p.stats.descent).toBeLessThan(5);
    expect(progress.at(-1)).toBe(1);
    expect(p.climbs).toHaveLength(1);
    expect(p.descents).toHaveLength(0);
    expect(p.steepSections.length).toBeGreaterThanOrEqual(1);
    expect(p.points[0]!.eRaw).toBeCloseTo(100, 3);
  });

  it('uses supplied route elevations over a bridge when available', async () => {
    const r = route(straight(0.02));
    const length = cumulativeDistances(r.coordinates).at(-1)!;
    r.elevations = [[0, 100], [length, 100 + length * 0.04]];
    const sampler = vi.fn(async () => new Float32Array());
    const profile = await buildProfile(r, { sampler });
    expect(sampler).not.toHaveBeenCalled();
    expect(profile.stats.maxGrade).toBeCloseTo(4, 2);
  });

  it('caps points and keeps minimum step', async () => {
    const coords = straight(30, 200); // ~2,500 km
    const t0 = performance.now();
    const p = await buildProfile(route(coords), { sampler: rampSampler(coords[0]!) });
    const ms = performance.now() - t0;
    expect(p.points.length).toBeLessThanOrEqual(6001);
    expect(p.step).toBeGreaterThan(25);
    expect(ms).toBeLessThan(1000);
    const short = await buildProfile(route(straight(0.02, 5)), {
      sampler: rampSampler(straight(0.02, 5)[0]!),
    });
    expect(short.step).toBe(25);
  });

  it('handles NaN samples by interpolating', async () => {
    const coords = straight(0.2);
    const sampler = vi.fn(async (pts: LngLat[]) =>
      Float32Array.from(pts, (_, i) => (i % 7 === 3 ? NaN : 50)),
    );
    const p = await buildProfile(route(coords), { sampler });
    expect(p.points.every((q) => q.e === 50)).toBe(true);
  });

  it('rejects when every sample is missing', async () => {
    const sampler = vi.fn(async (pts: LngLat[]) => new Float32Array(pts.length).fill(NaN));
    await expect(buildProfile(route(straight(0.2)), { sampler })).rejects.toThrow(/No elevation data/);
  });

  it('rejects with AbortError when aborted', async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(
      buildProfile(route(straight(0.2)), { signal: ctl.signal, sampler: rampSampler([0, 0]) }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    const ctl2 = new AbortController();
    const sampler = vi.fn(async (pts: LngLat[]) => {
      ctl2.abort();
      return new Float32Array(pts.length);
    });
    await expect(buildProfile(route(straight(0.2)), { signal: ctl2.signal, sampler })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('profile controller', () => {
  it('builds when routes change and clears when empty', async () => {
    const store = createStore(defaultState());
    const fake = vi.fn(async () => ({
      points: [],
      step: 25,
      demZoom: 12,
      stats: {} as never,
      climbs: [],
      descents: [],
      steepSections: [],
    }));
    startProfileController(store, fake);
    store.set({ routes: [route(straight(0.1))] });
    expect(store.get().profileStatus).toBe('loading');
    await vi.waitFor(() => expect(store.get().profileStatus).toBe('ready'));
    expect(store.get().profile).not.toBeNull();
    store.set({ routes: [] });
    expect(store.get().profileStatus).toBe('idle');
    expect(store.get().profile).toBeNull();
  });
  it('reports errors', async () => {
    const store = createStore(defaultState());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    startProfileController(store, async () => {
      throw new Error('boom');
    });
    store.set({ routes: [route(straight(0.1))] });
    await vi.waitFor(() => expect(store.get().profileStatus).toBe('error'));
    warn.mockRestore();
  });
});
