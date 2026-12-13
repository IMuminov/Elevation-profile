// Idle of a fill-up interval placed on its slices (docs/WEEKS_TRIPS_PLAN.md §4.3). The truck has no APU and no bunk
// heater, so all fuel burned standing is engine idle. Here: the case without GPS (engine hours − miles at the running
// speed, by elapsed time) and the share of the idle the track did not see (by unrecorded plus engine-unknown seconds).
// The idle on the recorded stops arrives with the day facts (Part 7). Pure.

/** What the idle sharing needs of a slice. `unrecordedS`/`unknownS` null without a track. */
export interface IdleSlice { startTs: number; endTs: number; unrecordedS?: number | null; unknownS?: number | null }

const elapsedS = (s: IdleSlice): number => Math.max(0, s.endTs - s.startTs) / 1000;

/** `totalS` shared over `slices` by `weights` (by elapsed seconds when they add up to nothing). */
function share(totalS: number, slices: readonly IdleSlice[], weights: readonly number[]): number[] {
  const sum = weights.reduce((t, w) => t + w, 0);
  const w = sum > 0 ? weights : slices.map(elapsedS);
  const all = w.reduce((t, x) => t + x, 0);
  return w.map((x) => (all > 0 ? (totalS * x) / all : 0));
}

/**
 * The idle the track did not see (`engineTime().idleOffTrackS`) shared over the trips and gaps of the interval by their
 * unrecorded plus engine-unknown seconds; by their elapsed seconds when those are all zero or unknown.
 */
export function shareOffTrack(idleOffTrackS: number, slices: readonly IdleSlice[]): number[] {
  return share(Math.max(0, idleOffTrackS), slices, slices.map((s) => (s.unrecordedS ?? 0) + (s.unknownS ?? 0)));
}

/**
 * No GPS, engine hours known: idle ≈ engine hours − miles ÷ `runMph` (never below 0), shared by elapsed time. An
 * estimate. Null per slice without engine hours or miles.
 */
export function idleNoGps(engineMinutes: number | null, miles: number | null, runMph: number, slices: readonly IdleSlice[]): (number | null)[] {
  if (engineMinutes === null || !(engineMinutes > 0) || miles === null || !(runMph > 0)) return slices.map(() => null);
  const idleS = Math.max(0, engineMinutes * 60 - (miles / runMph) * 3600);
  return share(idleS, slices, slices.map(elapsedS));
}
