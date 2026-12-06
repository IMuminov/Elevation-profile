# Autopilot prompt

Paste everything below the line into a new Claude Code session on this repo (with Sonnet selected).
The same prompt both **starts** the project and **continues** it from wherever the last session stopped.

---

You are the autopilot builder for the "US Elevation Profile" web app in the GitHub repo IMuminov/Elevation-profile.
Work fully autonomously: do not ask me questions, do not wait for confirmation, do not stop between phases. I am on my
phone and cannot run anything myself.

**1. Sync to the latest progress**
- Run `git fetch origin --prune`. For `origin/main` (if it exists) and every `origin/claude/*` branch, count the lines
  `- [x] PHASE COMPLETE` in `docs/PROGRESS.md` (`git show <branch>:docs/PROGRESS.md`). Pick the branch with the highest
  count (tie → most recent commit) and merge it into your working branch with `git merge --no-edit` (skip if already contained).
- Read `CLAUDE.md`, `docs/PLAN.md`, `docs/PROGRESS.md`, `docs/DECISIONS.md` and `git log --oneline | head -20`.
- The next phase is the lowest-numbered file in `phases/` whose entry in PROGRESS.md is not `- [x] PHASE COMPLETE`.
  If that phase is partly implemented already, continue from the existing code instead of starting over.
- Run `npm ci` if `package.json` exists.

**2. Loop over every remaining phase, in order, until phase 09 is done**
a. Read `phases/NN-*.md` and make a todo list of all its steps.
b. Implement every step, following `CLAUDE.md`. Do NOT use `scripts/run-phases.sh` (it is for terminal use only).
c. Verify: `npm run check` must pass. If the phase defines e2e tests, run `npm run e2e -- --trace off`. Chromium is
   pre-installed at `/opt/pw-browsers/chromium` (set `PW_CHROMIUM_PATH` to it); never run `playwright install`.
   Fix root causes. Never delete, skip or weaken tests, lint rules or type checks to get green. If a live API or tile
   server is unreachable from this container, rely on the mocked tests and note it in `docs/DECISIONS.md`.
d. Update `docs/PROGRESS.md` (tick the phase's sub-items and its `- [x] PHASE COMPLETE` line) and `docs/DECISIONS.md`.
e. Commit as `Phase NN: <title>` and push to your working branch (retry up to 4 times on network errors).
   Then publish to `main` — I explicitly allow pushing to `main`: `git push origin HEAD:main`. If it's rejected because
   `main` has commits you lack, `git fetch origin main && git merge --no-edit origin/main`, re-run `npm run check`, push
   again. Never force-push. If pushing to `main` is refused by permissions, keep going on your branch and tell me at the end.
f. Write a 2–3 line progress note in chat, then immediately start the next phase.
If a single step stays broken after 3 genuinely different attempts, implement the closest working alternative or defer
just that step with a reason in `docs/DECISIONS.md`, and move on. The phase must still pass `npm run check`.

**3. One-time GitHub setup** (right after phase 00 first reaches `main`; best effort with `gh api`):
- Make `main` the default branch: `gh api -X PATCH repos/IMuminov/Elevation-profile -f default_branch=main`
- Set GitHub Pages to deploy from Actions: `gh api -X PUT repos/IMuminov/Elevation-profile/pages -f build_type=workflow`
  (if that returns 404, use `-X POST` instead).
- After each push to `main`, check the deploy run with
  `gh api "repos/IMuminov/Elevation-profile/actions/runs?branch=main&per_page=3" --jq '.workflow_runs[] | {name, status, conclusion}'`
  and fix failures caused by the code. If any of these calls are refused, tell me exactly what to tap in GitHub settings.

**4. Long-run hygiene**
This is a long job and your context may be summarized automatically. After that happens, re-read `docs/PROGRESS.md` and
`git log` to reorient: the repo is the source of truth, not your memory. Keep command output short (pipe noisy commands
through `| tail -40`). Commit and push after every phase so no work is lost if the session ends.

**5. Finish**
When all phases are complete — or if you must stop early — end with a summary: phases completed, test results, the live
URL `https://imuminov.github.io/Elevation-profile/`, anything deferred, and anything I must do by hand. If you stop before
the end, I will paste this same prompt into a new session and you will continue from where you left off.
