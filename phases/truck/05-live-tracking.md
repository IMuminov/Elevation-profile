# Phase T05 — Live prediction and trip tracking

Spec sections: §8 and the tracking bullets of §13. Read NOTES.md and INTEGRATION.md first.

## Steps
1. `src/truck/state/truckStore.ts` (or keys in the existing store): profile, trip-tracking state, caches. Persist the
   profile and trip state through the existing persistence layer, with a persistent trip id.
2. `src/truck/live/livePrediction.ts` (pure): given filtered speed history, timestamps, local fuel grade (from the T02
   terrain at the current map-matched distance) and the profile, it returns the current fuel rate, MPG or state, and
   a quality flag. Acceleration comes from filtered speed over real elapsed time. It rejects stale or duplicate fixes,
   jumps and map-matching discontinuities.
3. `tripTracker.ts` (pure reducer): integrates fuel rate over elapsed time (trapezoid), never MPG. It tracks
   distance, time, fuel and coverage, handles gaps (no invented fuel, coverage reduced), background/resume, reroute
   (keeps the accumulated total), reset, and never double-counts intervals.
4. `liveController.ts`: subscribes to the store's existing position updates (no new watcher) and throttles to ~1 Hz.
   Runs only when the Truck page or tracking is active.
5. Tests: irregular timestamps, a GPS gap, a duplicate timestamp, reroute, resume after suspension, reset, idle,
   coasting, and no NaN/Infinity.

Gate: tracking tests pass and `npm run check` is green.
