import { buildProfile } from '../../src/profile/buildProfile';
import type { LngLat, Profile } from '../../src/types';
import { cumulativeDistances } from '../../src/util/geo';

/** Build a Profile from coordinates and an elevation function of distance-from-start (metres). */
export async function makeProfile(coords: LngLat[], elev: (d: number) => number): Promise<Profile> {
  const cum = cumulativeDistances(coords);
  const total = cum[cum.length - 1]!;
  void total;
  return buildProfile(
    { coordinates: coords, distance: 0, duration: 0, provider: 'osrm' },
    {
      sampler: async (pts: LngLat[]) => {
        const c = cumulativeDistances([coords[0]!, ...pts]);
        return Float32Array.from(pts, (_, i) => elev(c[i + 1]!));
      },
    },
  );
}

/** Meters → degrees of longitude at latitude 40 */
export const EAST = (m: number) => m / (111195 * Math.cos((40 * Math.PI) / 180));
export const NORTH = (m: number) => m / 111195;
