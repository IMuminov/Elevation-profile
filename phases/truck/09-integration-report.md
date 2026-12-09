# Phase T09 — Integration, performance and final report

Spec sections: §12 (performance), §13 (remaining bullets), §14 step 9 and §15. Read NOTES.md first.

## Steps
1. Close any gaps you find against the §15 acceptance criteria (check NOTES.md and DECISIONS.md for deferred items),
   keeping changes small.
2. Performance: a script under `scripts/perf/` (or a vitest bench-style test) that times a 2,500-mile synthetic route ×
   5 scenarios, a live update (< 10 ms target) and memory bounds. Report the measured numbers and the hardware
   (container CPU). Say plainly that no iPad testing happened.
3. Real calculated examples using the implemented engine (a small node/tsx script or a test that prints output):
   a table of 55/60/65/70/75 mph × grades −2, −1, 0, +1, +2, +4, +6 % with MPG or state (power-limited/coasting
   shown as a state, not a fake MPG), one representative synthetic route simulation, and a speed comparison. Label
   synthetic versus real data.
4. Run the full regression: `npm run check` and `npm run e2e -- --trace off`. Document any pre-existing failures.
5. Write `docs/truck/FINAL_REPORT.md` covering everything in §15: files changed, architecture, sources, calibration,
   drivetrain assumptions, gradient fixes, equations, test/build results, performance, the examples above, known
   blockers and incomplete work. Make no claims of real-world validation.
6. Add a short "Truck Optimization" section to README.md and a CHANGELOG entry.

Gate: full check and e2e results recorded, FINAL_REPORT.md complete.
