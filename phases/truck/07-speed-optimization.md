# Phase T07 — Speed optimization, cache and worker

Spec sections: §10, §12 (cache and performance paragraphs) and the speed-comparison bullets of §13. Read NOTES.md first.

## Steps
1. `speedOptimizer.ts`: scenarios over a configurable speed range (default 55–75 mph, 1 mph slider; cache 55, 60, 65,
   70 and 75). Every scenario shares the same route, profile and initial/end conditions; only the target changes.
   Known legal limits take precedence. Without limit data, scenarios are labelled hypothetical.
2. `financials.ts` (pure, no physics): fuel and money saved, extra hours, savings per extra hour (guarded near
   zero), balanced cost with an optional hourly value, and a plain-language sentence that is correct for every sign
   combination (for example: "At 65 mph you could save $24 in fuel and spend 33 more minutes driving than at 70 mph").
   Changing the diesel price or the time value only reruns this module.
3. `simulationCache.ts`: keyed by route id, elevation version, physics model version, profile hash, speed, initial
   state and settings. Memory is bounded (LRU).
4. `src/truck/worker/routeSimulationWorker.ts` via Vite module worker: versioned requests, cancellation, stale results
   dropped. A small client wrapper falls back to the main thread if Workers are unavailable (for example in tests).
5. Tests: scenarios share inputs; the sign of savings is right; zero/negative time differences; price/time changes
   don't rerun physics (spy); stale worker results are ignored; cache bound respected; a 2,000-mile synthetic route
   with 5 scenarios runs within a few seconds in Node. Record the measured time in NOTES.md.

Gate: consistent scenario and financial tests pass, and `npm run check` is green.
