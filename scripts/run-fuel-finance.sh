#!/usr/bin/env bash
# run-fuel-finance.sh — runs docs/FUEL_FINANCE_PLAN.md unattended, one fresh Claude Code session per part.
# Each part: new headless session (Sonnet, medium effort) → agent does the whole part, ticks the status table,
# commits → gate (`npm run check`; failures go back to a new session, up to RETRIES times) → merge to main
# (`git push origin HEAD:main` after merging origin/main) → next part. Stops after the last part or on the first failure.
#
# Usage:  scripts/run-fuel-finance.sh [--from N] [--to N] [--dry-run]
#         nohup scripts/run-fuel-finance.sh > logs/fuel-finance/runner.log 2>&1 &     # background
# Env:    MODEL=sonnet EFFORT=medium PERMISSION_MODE=bypassPermissions (run only in a throwaway container/VM)
#         RETRIES=2  E2E=1 (also run the e2e specs in the gate)  BRANCH=<working branch>  CLAUDE_BIN=claude
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$ROOT"
MODEL="${MODEL:-sonnet}"; EFFORT="${EFFORT:-medium}"; PERMISSION_MODE="${PERMISSION_MODE:-bypassPermissions}"
RETRIES="${RETRIES:-2}"; E2E="${E2E:-0}"; CLAUDE_BIN="${CLAUDE_BIN:-claude}"
PLAN=docs/FUEL_FINANCE_PLAN.md; LOGS="$ROOT/logs/fuel-finance"; mkdir -p "$LOGS"
FROM=1; TO=7; DRY=0
while [[ $# -gt 0 ]]; do case "$1" in
  --from) FROM=$2; shift 2;; --to) TO=$2; shift 2;; --dry-run) DRY=1; shift;; *) echo "unknown: $1" >&2; exit 2;; esac; done
export PW_CHROMIUM_PATH="${PW_CHROMIUM_PATH:-/opt/pw-browsers/chromium}"
BRANCH="${BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
done_part() { grep -qE "^\| $1 \|.*\| ☑ \|" "$PLAN"; }
title() { grep -E "^### Part $1:" "$PLAN" | sed 's/^### //'; }

prompt() { cat <<P
You are running unattended: never ask questions, never wait for confirmation. Read CLAUDE.md and $PLAN first.
Do ONLY Part $1 of the plan (${2}), completely: every task listed for the part, with the unit and e2e tests it names.
Rules of the plan apply (one part per session; do not start the next part).
Finish by: (1) \`npm run check\` passes; (2) the e2e specs you touched pass (\`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -- --trace off <spec>\`; never run playwright install); (3) tick row $1 in the status table at the bottom of $PLAN (change ☐ to ☑); (4) log deviations in docs/DECISIONS.md, update docs/PROGRESS.md and CHANGELOG.md; (5) commit with message "Fuel+Finance Part $1: <title>". Then STOP. Do not push and do not merge: the runner does that.
Known e2e failures that already fail before this redesign (not yours; do not fix by weakening, do not count them): fuel.spec:66,96,131; fuelpage.spec:47,103,127; loads.spec:81 (a \$3.4K vs \$3,400 text check); ipad.spec:202,319,364; mapmodes.spec:100 (flaky). A spec in this list that your part legitimately changes should be updated to the new design.
Never delete, skip or weaken tests or checks to get green. If a step stays broken after 3 different attempts, do the closest working alternative and record the deferral in docs/DECISIONS.md.
${3:-}
P
}

run_agent() { # $1 part, $2 prompt text, $3 logfile
  "$CLAUDE_BIN" -p "$2" --model "$MODEL" --effort "$EFFORT" --permission-mode "$PERMISSION_MODE" \
    --output-format text >> "$3" 2>&1
}
gate() { npm run check >> "$1" 2>&1 && { [[ "$E2E" != 1 ]] || npm run e2e -- --trace off >> "$1" 2>&1; }; }

publish() { # merge to main (fast path: push HEAD:main; else merge origin/main first)
  git fetch -q origin main || return 1
  if ! git merge-base --is-ancestor origin/main HEAD; then
    git merge --no-edit origin/main >> "$1" 2>&1 || { git merge --abort; return 1; }
    gate "$1" || return 1
  fi
  for i in 1 2 3 4; do git push -q origin "HEAD:$BRANCH" >> "$1" 2>&1 && git push -q origin HEAD:main >> "$1" 2>&1 && return 0; sleep $((i*3)); done
  return 1
}

[[ -d node_modules ]] || npm ci >> "$LOGS/npm.log" 2>&1
for n in $(seq "$FROM" "$TO"); do
  if done_part "$n"; then log "Part $n already done, skipping"; continue; fi
  T="$(title "$n")"; LOG="$LOGS/part-$n.log"; : > "$LOG"
  log "Part $n starts (${T:-?}) model=$MODEL effort=$EFFORT"
  [[ $DRY = 1 ]] && { prompt "$n" "$T"; continue; }
  extra=""; ok=0
  for attempt in $(seq 0 "$RETRIES"); do
    echo "=== session $((attempt+1)) ===" >> "$LOG"
    run_agent "$n" "$(prompt "$n" "$T" "$extra")" "$LOG"
    if [[ -n "$(git status --porcelain)" ]]; then git add -A && git commit -q -m "Fuel+Finance Part $n: ${T#Part $n: }" >> "$LOG" 2>&1; fi
    if done_part "$n" && gate "$LOG"; then ok=1; break; fi
    extra="A previous session on this part did not finish: either the status row is not ticked or \`npm run check\` fails. Look at git log and git status, finish the part, fix the failures at the root cause. Last check output:
$(tail -40 "$LOG" | cut -c1-300)"
    log "Part $n attempt $((attempt+1)) incomplete"
  done
  [[ $ok = 1 ]] || { log "Part $n FAILED after $((RETRIES+1)) sessions; see $LOG"; exit 1; }
  publish "$LOG" || { log "Part $n done but publishing to main failed; see $LOG"; exit 1; }
  log "Part $n complete and on main"
done
log "Runner finished"
