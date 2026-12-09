# Truck Optimization — progress

The runner (`scripts/run-truck-phases.sh`) reads the `## Phase TNN` headings and ticks `- [x] PHASE COMPLETE`.

## Phase T01 — Baseline, integration map & research
- [x] Baseline `npm run check` recorded
- [x] INTEGRATION.md
- [x] ASSUMPTIONS.md (research)
- [x] TRUCK config + test
- [x] PHASE COMPLETE

## Phase T02 — Elevation and grade quality
- [x] Audit of existing pipeline (NOTES.md)
- [x] src/truck/terrain/ (dedupe, resample, spikes, robust filter, grade helpers, 3 windows, quality, coverage)
- [x] Tests (tests/unit/truck/terrain.test.ts)
- [x] PHASE COMPLETE

## Phase T03 — Core physics and calibration
- [x] units.ts, profile.ts (validation, calibration provenance)
- [x] roadResistance.ts, fuelModel.ts (Willans efficiency, idle model, operating states)
- [x] calibration.ts (measured-flat only; historical fits nothing)
- [x] Tests (tests/unit/truck/physics.test.ts)
- [x] PHASE COMPLETE

## Phase T04 — Engine, transmission and vehicle dynamics
- [x] engineModel.ts (approximate torque curve)
- [x] transmissionModel.ts (observed 12th/11th, approximate lower gears, fallback, gear choice)
- [x] vehicleDynamics.ts (step, sustainableSpeed, braking demand)
- [x] Tests (tests/unit/truck/drivetrain.test.ts)
- [x] PHASE COMPLETE

## Phase T05 — Live prediction and trip tracking
- [x] truckStore.ts (persisted profile + trip with persistent id, bounded LRU cache)
- [x] livePrediction.ts (pure; rejects stale/duplicate/jump fixes)
- [x] tripTracker.ts (pure reducer; trapezoid fuel-rate integration, gaps, resume, reroute, reset)
- [x] liveController.ts (store subscription, ~1 Hz, active only when page/tracking on)
- [x] Tests (tracking.test.ts, liveController.test.ts)
- [x] PHASE COMPLETE

## Phase T06 — Full-route simulation, terrain impact and remaining forecast
- [x] routeSimulator.ts (carried speed/gear state, sub-steps, guards, coverage, spans)
- [x] speedProfile.ts / lookup.ts (anticipatory deceleration, simAt)
- [x] terrainComparison.ts (cached flat counterfactual, terrain impact)
- [x] tripAggregator.ts (remaining + updated forecast, original kept separate)
- [x] Tests (simulation.test.ts)
- [x] PHASE COMPLETE

## Phase T07 — Speed optimization, cache and worker
- [x] speedOptimizer.ts (scenarios share inputs; only missing speeds computed; pure evaluation layer)
- [x] financials.ts (pure; sentence correct for all sign combinations; near-zero guards)
- [x] simulationCache.ts (key = route, elevation version, model version, profile hash, speed, settings; bounded LRU)
- [x] worker/ (protocol, handler, routeSimulationWorker, createWorker, simulationClient with versioning/cancel/fallback)
- [x] Tests (optimizer.test.ts) and 2,000 mi performance check
- [x] PHASE COMPLETE

## Phase T08 — Truck Optimization page (minimal UI)
- [x] Top-level switch (Truck button in the route panel header, >= 44 px) + lazy `import()` overlay; map/route/GPS/trip state untouched
- [x] src/truck/ui/: page, metricsView (exactly six metrics), speedPanel (slider + sentence), comparisonPanel (collapsed table + uPlot chart), settingsPanel (four fields + Advanced), diagnostics
- [x] Settings persisted (ep:truck:settings:v1), validated, reset; empty states; incomplete forecasts never shown as numbers
- [x] Tests: ui.test.ts (formatters, view-model, settings) and tests/e2e/truck.spec.ts (desktop + mobile, axe, 44 px, screenshots)
- [x] PHASE COMPLETE

## Phase T09 — Integration, performance and final report
- [x] Acceptance gaps reviewed against spec section 15
- [x] Performance and calculated examples (tests/unit/truck/examples.test.ts, docs/truck/generated/EXAMPLES.md)
- [x] Full check and e2e recorded (392 unit tests; 72 e2e passed, 20 @network skipped)
- [x] docs/truck/FINAL_REPORT.md, README section, CHANGELOG entry
- [x] PHASE COMPLETE
