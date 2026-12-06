# US Elevation Profile

A web app (static, deployable to GitHub Pages) with:

- **3D elevation map of the US** — pinch/zoom/tilt, real 3D terrain, hillshade, and colors that change with elevation.
- **Route elevation profile** — pick a start and destination (car via OSRM, or truck via OpenRouteService HGV), and get an
  interactive chart colored by grade, linked to the map.
- **Live location** — GPS snapped to the route, with a "What's ahead" panel showing upcoming climbs, descents, and steep-grade warnings.

> Status: **planning complete, implementation not started.** See `docs/PLAN.md` for the full spec.

## How this repo is built (phase workflow)

| File | Purpose |
|---|---|
| `docs/PLAN.md` | Full technical spec: architecture, data sources, algorithms, UI, tests, deploy |
| `CLAUDE.md` | Rules every coding agent follows in this repo |
| `phases/00…09-*.md` | One detailed prompt per phase |
| `scripts/run-phases.sh` | Runs each phase with Claude Code (Sonnet), checks it, retries fixes, then commits |
| `docs/PROGRESS.md` / `docs/DECISIONS.md` | Phase checklist / log of decisions and deviations |

### Option A — automatic (headless)
```bash
npm i -g @anthropic-ai/claude-code      # if not installed; then sign in once with `claude`
scripts/run-phases.sh --list            # status
scripts/run-phases.sh --only 0          # run one phase (recommended: go one at a time and look at the result)
scripts/run-phases.sh                   # or run all remaining phases in order
scripts/run-phases.sh --push            # push after each phase
MODEL=claude-sonnet-5-5 E2E=1 scripts/run-phases.sh --from 3 --to 5
```

### Option C — fully automatic from chat (no computer needed)
Paste the prompt in `AUTOPILOT.md` into a new Claude Code session (Sonnet). It starts or resumes automatically and builds all remaining phases.

### Option B — interactive (e.g. Claude Code on the web with Sonnet selected)
Start a session on this repo and say:
> Read CLAUDE.md and docs/PLAN.md, then implement phases/00-scaffold.md completely. Run `npm run check` until it passes, update docs/PROGRESS.md, and commit.

Repeat for 01, 02, … (or run `scripts/run-phases.sh --print N` to get the exact prompt).

## Deploy (GitHub Pages)
Phase 00 adds `.github/workflows/deploy.yml`. One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
Every push to `main` deploys to `https://imuminov.github.io/Elevation-profile/`.
