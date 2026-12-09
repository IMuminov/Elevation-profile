# Truck Optimization — rules shared by every phase (read once per session)

The feature spec is `docs/truck/SPEC.md`. Each phase file lists the spec sections to read: read **only those
sections** (use `grep -n '^## ' docs/truck/SPEC.md`, then Read with offset/limit). Don't read `docs/PLAN.md` in
full: grep it for the section you need.

## Adapting the spec to this repository (these override the spec where they conflict)
- **No React or other framework** (CLAUDE.md rule 5). Spec §12 names React components and hooks: implement them as
  plain TS modules + DOM using `h()` from `src/ui/dom.ts`. "Hooks" become small controller modules that subscribe to
  the existing store (`src/state/store.ts`).
- Feature folder: `src/truck/` with `physics/`, `simulation/`, `state/`, `ui/`, `worker/`. Tests go in `tests/unit/truck/`.
- SI units internally. Unit conversions are in `src/truck/physics/units.ts`, which reuses `src/util/units.ts` where it can.
- Truck defaults and thresholds go in a `TRUCK` section of `src/config.ts`, or in `src/truck/config.ts` if
  `src/config.ts` would grow past ~300 lines. Log that choice in `docs/DECISIONS.md`.
- Persist settings through `src/state/persist.ts` / the existing store. Never add a second GPS watcher: read position from
  the store that `src/live/` already writes.
- Modules < ~300 lines, strict TS, no `any`, pure logic covered by unit tests. No new runtime dependencies
  without a logged decision. No paid APIs. No network at runtime for calculations.
- Load the Truck page with a dynamic `import()` so the main bundle and the existing app's startup stay unaffected.

## Working efficiently (the runner pays for every token)
- Inspect only the files the phase needs. Don't dump large files; Read with offset/limit and grep.
- Every session runs on Sonnet 5.5 (`claude-sonnet-5-5`); the runner enforces it. Don't spawn subagents. Don't re-run the full test suite repeatedly: run `npx vitest run tests/unit/truck`
  while iterating, and `npm run check` once at the end (plus a final re-run after fixes).
- Pipe noisy output through `| tail -40`.

## Every phase ends with
1. `npm run check` passing. Never skip, delete or weaken tests or lint/type rules to get green.
2. `docs/truck/PROGRESS.md`: tick this phase's sub-items (add them if missing). Leave the `PHASE COMPLETE` line
   alone; the runner ticks it.
3. Log deviations, approximations and deferred items in `docs/DECISIONS.md` (date, "Truck TNN", what, why).
4. `docs/truck/NOTES.md`: append ≤ 10 lines covering what was built, key files, decisions and blockers. This is the
   hand-off to the next session (which has no memory of yours), so make it precise and short.
5. **Do not commit or push**: the runner does it (PHASE_RUNNER=1).
6. If something is impossible, implement the closest honest alternative, document it, and keep going. Don't stop to ask.
7. End with a ≤ 10-line summary: built, test results, deferred.
