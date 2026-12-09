# Phase T06 — Full-route simulation, terrain impact and remaining forecast

Spec sections: §9 and the simulation bullets of §13. Read NOTES.md first. Use the T02 terrain and the T03/T04
dynamics. Don't re-implement physics.

## Steps
1. `src/truck/simulation/routeSimulator.ts`: steps along the resampled terrain (25–100 m, with sub-steps for
   stability) and carries speed and gear. Includes a documented initial speed, anticipatory deceleration for known
   speed changes where data exists, and termination guards. Outputs cumulative distance/time/fuel arrays
   (Float64Array), totals, power-limited and braking spans, and a coverage/quality summary. ETA is moving time only.
2. `terrainComparison.ts`: a flat counterfactual (same distance, profile, target and initial/end conditions), cached;
   terrainImpact = actual − flat.
3. `tripAggregator.ts`: remaining fuel/time from the current map-matched distance (interpolated within a segment), and
   updated total = tracked + remaining only when coverage supports it. The original forecast is kept separately.
4. Tests: the flat 500 mi fixture (flat calibration, steady 70 mph) gives 62.5 gal, 8 MPG and ≈ 7 h 9 min; sustained
   climb; downhill; mixed terrain; reduced sustainable speed; continuous state (no reset to target per segment);
   termination; step-size convergence within 1 % fuel/time on clean synthetic cases; a route with equal endpoint
   elevations still has nonzero terrain impact.

Gate: synthetic and convergence tests pass, and `npm run check` is green.
