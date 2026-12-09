# Truck Optimization — hand-off notes between phase sessions

Each phase appends ≤ 10 lines: built, key files, decisions, blockers. Keep it short: every later session reads it.

## T01 (baseline, integration, research)
- Baseline: `npm run check` passed on a clean tree (lint, typecheck, tests, build; no pre-existing failures).
- Built: `docs/truck/INTEGRATION.md` (store keys, route/profile/live interfaces, layout, how to add the Truck view as an overlay), `docs/truck/ASSUMPTIONS.md`, `src/truck/config.ts` (`TRUCK`), `tests/unit/truck/config.test.ts`.
- Research (5 web requests): no public DD15 BSFC/torque data or DT12 per-gear ratios found; spec priors kept. EPA CdA bins for high-roof sleepers: 3.90–7.15 m² (prior 5.5 fits).
- No route id exists: T07 must build a `routeKey()`; truck settings should use their own key `ep:truck:v1`.
- Config is in `src/truck/config.ts` (logged in DECISIONS.md).
