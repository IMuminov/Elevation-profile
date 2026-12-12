// How much of a fill-up interval the track accounts for (pure). The Trip Logger stops recording a few minutes after the
// truck's power goes off ("Power" mode), so a long parked stop leaves a hole in the track although nothing was missed:
// the truck is where it was. Counting such holes as missing time made a fully recorded day read 94 % and its GPS miles
// were scaled up by it, so a correct trip reading was flagged (owner, 2026-12-12: 471 trip mi vs "about 501").
import { TRIP } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { Step } from './steps';

export interface IntervalTrack {
  /** Seconds with track. */
  coveredS: number;
  /** Seconds of holes where the truck did not move (the positions on both sides agree): nothing was missed. */
  parkedS: number;
  /** Seconds of holes inside the track where the truck moved, and their straight-line distance (m). */
  movedS: number;
  movedM: number;
  /** Track distance while moving (m). */
  driveM: number;
}

/**
 * The interval `fromTs`–`toTs` over `steps` (any order). `from`/`to` are the two fill-ups' places when known: a hole between
 * the earlier fill-up and the first fix (or the last fix and the later fill-up) is parked when the fix is at that place.
 */
export function intervalTrack(steps: readonly Step[], fromTs: number, toTs: number, from: LngLat | null, to: LngLat | null): IntervalTrack {
  const L = TRIP.link;
  const inside = steps.filter((s) => s.t1 > fromTs && s.t1 <= toTs).sort((a, b) => a.t1 - b.t1);
  const out: IntervalTrack = { coveredS: 0, parkedS: 0, movedS: 0, movedM: 0, driveM: 0 };
  let prev: Step | null = null;
  for (const s of inside) {
    out.coveredS += s.dt;
    out.driveM += s.driveM;
    const holeS = prev ? (s.t0 - prev.t1) / 1000 : 0;
    if (prev && holeS > 0) {
      // the fix at s.t0 is within s.distM of s's position (its later fix)
      const d = Math.max(0, haversine([prev.lng, prev.lat], [s.lng, s.lat]) - s.distM);
      if (d <= L.parkedHoleM) out.parkedS += holeS;
      else { out.movedS += holeS; out.movedM += d; }
    }
    prev = s;
  }
  const first = inside[0], last = inside[inside.length - 1];
  const near = (p: LngLat | null, s: Step | undefined): boolean => !!p && !!s && haversine(p, [s.lng, s.lat]) <= L.parkedEdgeM;
  if (first && near(from, first)) out.parkedS += Math.max(0, (first.t0 - fromTs) / 1000);
  if (last && near(to, last)) out.parkedS += Math.max(0, (toTs - last.t1) / 1000);
  return out;
}
