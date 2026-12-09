#!/usr/bin/env bash
# run-truck-phases.sh: build the Truck Optimization feature (docs/truck/SPEC.md) phase by phase, unattended.
#
# For each phase in phases/truck/NN-*.md that is not yet ticked in docs/truck/PROGRESS.md:
#   1. a FRESH headless Claude Code session implements the phase (new session per phase = small context);
#   2. the runner verifies with `npm run check` (+ Playwright e2e for the UI phases);
#   3. on failure the SAME session is resumed with the failing output (prompt cache stays warm = cheap),
#      then, if still red, a fresh "repair" session takes over;
#   4. the runner ticks the phase, appends a row to docs/truck/RUN_REPORT.md, commits "Truck TNN: <title>" and pushes.
# Usage limits / overload / network errors never stop it: it sleeps and retries the same step.
# It is resumable: re-running it continues at the first unticked phase.
#
# Usage:
#   scripts/run-truck-phases.sh --background   # detach (nohup) and run every remaining phase; returns immediately
#   scripts/run-truck-phases.sh                # run in the foreground
#   scripts/run-truck-phases.sh --status       # phase checklist, runner state, last report lines
#   scripts/run-truck-phases.sh --follow       # tail the background log
#   scripts/run-truck-phases.sh --stop         # stop the background runner (current phase can be resumed later)
#   scripts/run-truck-phases.sh --only 3       # run phase T03 only (also --from N / --to N)
#   scripts/run-truck-phases.sh --print 3      # print the prompt for T03 (to paste into an interactive session)
#   scripts/run-truck-phases.sh --dry-run      # show what would run without calling Claude
#
# Environment overrides:
#   The model is fixed: every session MUST run on Sonnet 5.5 (claude-sonnet-5-5). MODEL cannot be overridden;
#   each call's reported model usage is checked, and any session served by another model is retried.
#   EFFORT=medium (low|medium|high)   PERMISSION_MODE=acceptEdits
#   RETRIES=2        fix-up turns in the same session before a fresh repair session
#   MAX_ROUNDS=3     fresh repair sessions per phase before the runner parks the phase (0 = unlimited, may burn usage)
#   LIMIT_SLEEP=900  seconds to wait when a usage/rate limit is hit (retries forever)
#   E2E_FROM=8       run `npm run e2e` in the gate from this phase on (0 = never)
#   PUSH=1           push the branch after every phase commit
#   NOTIFY_CMD=      optional shell command run after every phase with the message in $MSG
#                    e.g. NOTIFY_CMD='curl -s -d "$MSG" ntfy.sh/my-private-topic'
#   CLAUDE_BIN=claude

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

REQUIRED_MODEL="claude-sonnet-5-5"   # Sonnet 5.5: mandatory for this plan
if [[ -n "${MODEL:-}" && "${MODEL}" != "$REQUIRED_MODEL" ]]; then
  echo "This runner must use Sonnet 5.5 ($REQUIRED_MODEL); ignoring MODEL=$MODEL" >&2
fi
MODEL="$REQUIRED_MODEL"
EFFORT="${EFFORT:-medium}"
PERMISSION_MODE="${PERMISSION_MODE:-acceptEdits}"
RETRIES="${RETRIES:-2}"
MAX_ROUNDS="${MAX_ROUNDS:-3}"
LIMIT_SLEEP="${LIMIT_SLEEP:-900}"
E2E_FROM="${E2E_FROM:-8}"
PUSH="${PUSH:-1}"
NOTIFY_CMD="${NOTIFY_CMD:-}"
CLAUDE_BIN="${CLAUDE_BIN:-claude}"

PHASE_DIR="$ROOT/phases/truck"
PROGRESS="$ROOT/docs/truck/PROGRESS.md"
REPORT="$ROOT/docs/truck/RUN_REPORT.md"
LOG_DIR="$ROOT/logs/truck"
PIDFILE="$ROOT/logs/truck-runner.pid"
BGLOG="$ROOT/logs/truck-runner.out"
[[ -d /opt/pw-browsers/chromium ]] && export PW_CHROMIUM_PATH="${PW_CHROMIUM_PATH:-/opt/pw-browsers/chromium}"

FROM=1; TO=99; ONLY=""; DRY=0; PRINT=""; MODE=run

usage() { sed -n '2,31p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }
ORIG_ARGS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --background) MODE=background; shift; continue ;;
    --status) MODE=status ;;  --follow) MODE=follow ;;  --stop) MODE=stop ;;
    --dry-run) DRY=1 ;;
    --only) ONLY=$((10#$2)); ORIG_ARGS+=("$1" "$2"); shift 2; continue ;;
    --from) FROM=$((10#$2)); ORIG_ARGS+=("$1" "$2"); shift 2; continue ;;
    --to)   TO=$((10#$2));   ORIG_ARGS+=("$1" "$2"); shift 2; continue ;;
    --print) PRINT=$((10#$2)); shift 2; continue ;;
    -h|--help) usage 0 ;;
    *) echo "Unknown argument: $1" >&2; usage 1 ;;
  esac
  ORIG_ARGS+=("$1"); shift
done

ts()   { date '+%Y-%m-%d %H:%M:%S'; }
say()  { printf '[%s] ▶ %s\n' "$(ts)" "$*"; }
ok()   { printf '[%s] ✔ %s\n' "$(ts)" "$*"; }
warn() { printf '[%s] ! %s\n' "$(ts)" "$*"; }
die()  { printf '[%s] ✘ %s\n' "$(ts)" "$*" >&2; exit 1; }

notify() { # $1 = message
  [[ -n "$NOTIFY_CMD" ]] || return 0
  MSG="$1" bash -c "$NOTIFY_CMD" >/dev/null 2>&1 || warn "NOTIFY_CMD failed"
}

runner_pid() { [[ -f "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null && cat "$PIDFILE"; }

phase_files() { ls "$PHASE_DIR"/[0-9][0-9]-*.md 2>/dev/null | sort; }
phase_num()   { basename "$1" | cut -c1-2; }
phase_title() { head -1 "$1" | sed -E 's/^# *Phase T?[0-9]+ *— *//'; }

is_complete() { # $1 = NN
  awk -v h="## Phase T$1" '
    index($0, h) == 1 { inside = 1; next }
    /^## Phase / { inside = 0 }
    inside && /^- \[x\] PHASE COMPLETE/ { found = 1 }
    END { exit found ? 0 : 1 }' "$PROGRESS"
}

mark_complete() { # $1 = NN
  python3 - "$PROGRESS" "$1" <<'PY'
import sys, re
path, nn = sys.argv[1], sys.argv[2]
s = open(path).read()
pat = re.compile(r'(## Phase T' + nn + r'\b.*?)- \[ \] PHASE COMPLETE', re.S)
s2, n = pat.subn(r'\1- [x] PHASE COMPLETE', s, count=1)
if n == 0 and ('## Phase T' + nn) not in s:
    s2 = s.rstrip() + f"\n\n## Phase T{nn}\n- [x] PHASE COMPLETE\n"
open(path, 'w').write(s2)
PY
}

status() {
  echo "Truck Optimization phases:"
  for f in $(phase_files); do nn="$(phase_num "$f")"
    if is_complete "$nn"; then m="x"; else m=" "; fi
    printf '  [%s] T%s %s\n' "$m" "$nn" "$(phase_title "$f")"
  done
  if pid="$(runner_pid)"; then echo "Runner: RUNNING (pid $pid), log: ${BGLOG#$ROOT/}"; else echo "Runner: not running"; fi
  [[ -f "$REPORT" ]] && { echo "Last report lines:"; tail -n 6 "$REPORT"; }
  [[ -f "$BGLOG" ]] && { echo "Last log lines:"; tail -n 5 "$BGLOG"; }
}

# ---------------- prompts ----------------
build_prompt() { # $1 = phase file
  local f="$1" nn; nn="$(phase_num "$f")"
  cat <<EOF
You are implementing Phase T$nn of the Truck Optimization feature in this repository, unattended (nobody can
answer questions). Earlier phases were done by other sessions; the repository is the only memory.

Start by reading, in this order: phases/truck/COMMON.md (rules that override the spec), docs/truck/NOTES.md
(hand-off notes), docs/truck/PROGRESS.md, then \`git log --oneline | head -15\`. CLAUDE.md is already in your context.
If this phase is partly implemented already (an earlier attempt), continue from the existing code.

Do ONLY Phase T$nn, below. Do not start later phases. Do not commit or push.

==================== PHASE T$nn (phases/truck/$(basename "$f")) ====================
$(cat "$f")
EOF
}

fix_prompt() { # $1 = NN, $2 = gate file
  cat <<EOF
The runner's verification for Phase T$1 failed. Fix the root causes: don't delete, skip or weaken tests or
lint/type rules. Run the failing command until it passes, then run \`npm run check\` once more. Don't commit.
Update docs/truck/NOTES.md if a decision changed.

Last lines of the failing output:
\`\`\`
$(tail -n 80 "$2")
\`\`\`
EOF
}

repair_prompt() { # $1 = phase file, $2 = gate file
  local nn; nn="$(phase_num "$1")"
  cat <<EOF
$(build_prompt "$1")

==================== REPAIR MODE ====================
A previous session implemented most of Phase T$nn but verification still fails after several fix attempts.
Inspect \`git status\` / \`git diff --stat\` to see the uncommitted work, find the root cause of the failure below and
finish the phase. If one step is genuinely impossible, implement the closest honest alternative or defer only that
step with a reason in docs/DECISIONS.md, but \`npm run check\` must pass. Don't weaken tests or rules.

Failing output:
\`\`\`
$(tail -n 80 "$2")
\`\`\`
EOF
}

# ---------------- agent call ----------------
ALLOWED_TOOLS=(
  "Read" "Edit" "Write" "Glob" "Grep" "TodoWrite" "WebFetch" "WebSearch"
  "Bash(npm:*)" "Bash(npx:*)" "Bash(node:*)" "Bash(python3:*)" "Bash(timeout:*)"
  "Bash(git status:*)" "Bash(git diff:*)" "Bash(git log:*)" "Bash(git show:*)" "Bash(git ls-files:*)"
  "Bash(ls:*)" "Bash(mkdir:*)" "Bash(cp:*)" "Bash(mv:*)" "Bash(rm:*)" "Bash(touch:*)" "Bash(cat:*)"
  "Bash(head:*)" "Bash(tail:*)" "Bash(wc:*)" "Bash(grep:*)" "Bash(find:*)" "Bash(sed:*)" "Bash(sort:*)"
  "Bash(curl:*)" "Bash(gh api:*)"
)
# Subagents multiply usage; git writes are the runner's job.
DISALLOWED_TOOLS=("Agent" "Task" "Bash(git commit:*)" "Bash(git push:*)" "Bash(git reset:*)" "Bash(git checkout:*)")

LAST_SID=""; LAST_RESULT=""; RUN_COST=0; RUN_TURNS=0

# One Claude call. $1 prompt, $2 log, $3 resume session id ('' = fresh session).
# Returns 0 ok, 2 usage/rate limit, 1 other error.
claude_once() {
  local prompt="$1" log="$2" resume="${3:-}" out="$2.json"
  local args=(-p "$prompt" --model "$MODEL" --output-format json --permission-mode "$PERMISSION_MODE"
              --strict-mcp-config --allowedTools "${ALLOWED_TOOLS[@]}" --disallowedTools "${DISALLOWED_TOOLS[@]}")
  [[ -n "$EFFORT" ]] && args+=(--effort "$EFFORT")
  [[ -n "$resume" ]] && args+=(--resume "$resume")
  { echo; echo "===== $(ts) claude call (resume=${resume:-fresh}) ====="; } >> "$log"
  PHASE_RUNNER=1 "$CLAUDE_BIN" "${args[@]}" > "$out" 2>> "$log" < /dev/null
  local rc=$?
  cat "$out" >> "$log"
  local parsed
  parsed="$(python3 - "$out" <<'PY'
import json, sys, re
raw = open(sys.argv[1], errors='replace').read()
try:
    d = json.loads(raw.strip().splitlines()[-1]) if raw.strip() else {}
except Exception:
    d = {}
res = str(d.get('result', '') or '')
text = (res + ' ' + raw[-2000:]).lower()
limit = bool(re.search(r'usage limit|hit your limit|limit reached|rate[ _-]?limit|overloaded|\b429\b|\b529\b|resets? at|try again later', text))
print('SID=' + str(d.get('session_id', '')))
print('ERR=' + ('1' if d.get('is_error') or not d else '0'))
print('LIMIT=' + ('1' if limit else '0'))
print('COST=' + str(d.get('total_cost_usd', 0) or 0))
print('TURNS=' + str(d.get('num_turns', 0) or 0))
mu = d.get('modelUsage') or {}
print('MODELS=' + ','.join(sorted(mu.keys())))
print('RESULT_B64=' + __import__('base64').b64encode(res[-3000:].encode()).decode())
PY
)"
  local sid err limit cost turns rb models
  sid="$(sed -n 's/^SID=//p' <<<"$parsed")"; err="$(sed -n 's/^ERR=//p' <<<"$parsed")"
  limit="$(sed -n 's/^LIMIT=//p' <<<"$parsed")"; cost="$(sed -n 's/^COST=//p' <<<"$parsed")"
  models="$(sed -n 's/^MODELS=//p' <<<"$parsed")"
  turns="$(sed -n 's/^TURNS=//p' <<<"$parsed")"; rb="$(sed -n 's/^RESULT_B64=//p' <<<"$parsed")"
  [[ -n "$sid" ]] && LAST_SID="$sid"
  LAST_RESULT="$(base64 -d <<<"$rb" 2>/dev/null || true)"
  RUN_COST="$(python3 -c "print(round($RUN_COST + float('${cost:-0}'), 4))")"
  RUN_TURNS=$((RUN_TURNS + ${turns:-0}))
  if [[ $rc -ne 0 || "$err" == "1" ]]; then
    [[ "$limit" == "1" ]] && return 2
    return 1
  fi
  # Must have been served by Sonnet 5.5 (small helper models for internal tasks may also appear).
  if [[ -n "$models" && ",$models," != *",$REQUIRED_MODEL"* ]]; then
    warn "Session was served by '$models', not $REQUIRED_MODEL (fallback?), treating as a failed call"
    echo "MODEL MISMATCH: $models" >> "$log"
    return 3
  fi
  return 0
}

# Calls Claude, waiting out usage limits indefinitely and retrying transient failures with backoff.
claude_call() { # $1 prompt, $2 log, $3 resume id
  local tries=0 rc
  while :; do
    claude_once "$@"; rc=$?
    case $rc in
      0) return 0 ;;
      3) warn "Waiting ${LIMIT_SLEEP}s for Sonnet 5.5 to be available, then retrying"
         notify "Truck runner: Sonnet 5.5 unavailable, waiting"
         sleep "$LIMIT_SLEEP" ;;
      2) warn "Usage/rate limit hit, sleeping ${LIMIT_SLEEP}s then retrying (does not count as an attempt)"
         notify "Truck runner: usage limit hit, waiting $((LIMIT_SLEEP / 60)) min"
         sleep "$LIMIT_SLEEP" ;;
      *) tries=$((tries + 1))
         if [[ $tries -ge 4 ]]; then warn "Claude call failed $tries times; continuing to verification"; return 1; fi
         warn "Claude call failed (attempt $tries), retrying in $((60 * tries))s"; sleep $((60 * tries))
         # A resumed session that failed to start is retried fresh only on the last try.
         [[ $tries -eq 3 ]] && set -- "$1" "$2" "" ;;
    esac
  done
}

# ---------------- verification / git ----------------
gate() { # $1 = NN, $2 = gate output file
  local n=$((10#$1)) rc
  if [[ ! -d node_modules || package-lock.json -nt node_modules ]]; then npm ci > "$2" 2>&1 || npm install >> "$2" 2>&1; fi
  npm run check > "$2" 2>&1; rc=$?
  if [[ $rc -eq 0 && "$E2E_FROM" -gt 0 && $n -ge "$E2E_FROM" ]]; then
    npm run e2e -- --trace off >> "$2" 2>&1; rc=$?
  fi
  return $rc
}

git_push() {
  [[ "$PUSH" == "1" ]] || return 0
  local br; br="$(git branch --show-current)"
  for i in 1 2 3 4; do
    if git push -q -u origin "$br" 2>>"$LOG_DIR/push.log"; then return 0; fi
    if git fetch -q origin "$br" 2>/dev/null && ! git merge-base --is-ancestor FETCH_HEAD HEAD; then
      warn "Remote branch has new commits, merging"; git merge -q --no-edit FETCH_HEAD || { git merge --abort; warn "Merge conflict, not pushing"; return 1; }
    fi
    warn "push failed, retry $i"; sleep $((2 ** i * 5))
  done
  warn "Push failed after retries (work is committed locally)"; return 1
}

commit_all() { # $1 = message
  git add -A
  git diff --cached --quiet && { warn "Nothing to commit"; return 0; }
  git commit -q -m "$1" -m "Automated by scripts/run-truck-phases.sh (model: $MODEL, effort: $EFFORT)" && ok "Committed: $1"
  git_push
}

report_row() { # NN title status minutes attempts
  [[ -f "$REPORT" ]] || printf '# Truck Optimization: runner report\n\n| Phase | Title | Status | Finished | Minutes | Fix attempts | Turns | API-equivalent $ |\n|---|---|---|---|---:|---:|---:|---:|\n' > "$REPORT"
  # Rows go above the per-phase summaries section.
  python3 - "$REPORT" "| T$1 | $2 | $3 | $(ts) | $4 | $5 | $RUN_TURNS | $RUN_COST |" <<'PY'
import sys
path, row = sys.argv[1], sys.argv[2]
s = open(path).read()
marker = '\n## Phase summaries'
if marker in s:
    head, tail = s.split(marker, 1)
    s = head.rstrip('\n') + '\n' + row + '\n' + marker + tail
else:
    s = s.rstrip('\n') + '\n' + row + '\n'
open(path, 'w').write(s)
PY
  grep -q '^## Phase summaries' "$REPORT" || printf '\n## Phase summaries\n' >> "$REPORT"
  { printf '\n### T%s: %s (%s)\n' "$1" "$2" "$3"; printf '%s\n' "$LAST_RESULT" | tail -n 15; } >> "$REPORT"
}

# ---------------- modes ----------------
case "$MODE" in
  status) status; exit 0 ;;
  follow) exec tail -n 50 -F "$BGLOG" ;;
  stop)   if pid="$(runner_pid)"; then kill -- -"$(ps -o pgid= "$pid" | tr -d ' ')" 2>/dev/null || kill "$pid"; rm -f "$PIDFILE"; ok "Stopped runner (pid $pid). Uncommitted phase work stays in the tree; re-run to resume."; else echo "Runner not running"; fi; exit 0 ;;
  background)
    if pid="$(runner_pid)"; then die "Runner already running (pid $pid). Use --status / --stop."; fi
    mkdir -p "$(dirname "$BGLOG")"
    nohup setsid "$0" "${ORIG_ARGS[@]}" >> "$BGLOG" 2>&1 < /dev/null &
    echo $! > "$PIDFILE"
    ok "Runner started in background (pid $!). Follow: scripts/run-truck-phases.sh --follow | status: --status"
    exit 0 ;;
esac

if [[ -n "$PRINT" ]]; then
  f="$(ls "$PHASE_DIR"/"$(printf '%02d' "$PRINT")"-*.md 2>/dev/null | head -1)"; [[ -n "$f" ]] || die "No phase $PRINT"
  build_prompt "$f"; exit 0
fi

# ---------------- preflight ----------------
command -v node >/dev/null || die "node is required"
command -v python3 >/dev/null || die "python3 is required"
[[ "$DRY" == "1" ]] || command -v "$CLAUDE_BIN" >/dev/null || die "Claude Code CLI not found ($CLAUDE_BIN)"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "Not a git repository"
mkdir -p "$LOG_DIR"
exec 9> "$ROOT/logs/truck-runner.lock"
flock -n 9 || die "Another truck runner holds the lock"
[[ -f "$PIDFILE" ]] || echo $$ > "$PIDFILE"
trap 'rm -f "$PIDFILE"' EXIT
if [[ -n "$(git status --porcelain)" ]]; then
  warn "Working tree not clean: assuming it is an interrupted phase's work; it will be included in that phase's commit."
fi
say "Truck runner start: model=$MODEL effort=$EFFORT branch=$(git branch --show-current)"

# ---------------- main loop ----------------
for f in $(phase_files); do
  nn="$(phase_num "$f")"; n=$((10#$nn)); title="$(phase_title "$f")"
  if [[ -n "$ONLY" ]]; then [[ $n -eq $ONLY ]] || continue; else [[ $n -ge $FROM && $n -le $TO ]] || continue; fi
  if is_complete "$nn"; then ok "T$nn already complete, skipping"; continue; fi

  log="$LOG_DIR/T$nn-$(date +%Y%m%d-%H%M%S).log"; gatef="$log.gate"
  say "Phase T$nn: $title (log: ${log#$ROOT/})"
  if [[ "$DRY" == "1" ]]; then build_prompt "$f" | head -20; echo "…"; continue; fi

  start=$(date +%s); RUN_COST=0; RUN_TURNS=0; LAST_SID=""; attempts=0; round=1
  claude_call "$(build_prompt "$f")" "$log" "" || true
  phase_sid="$LAST_SID"

  until gate "$nn" "$gatef"; do
    attempts=$((attempts + 1)); fix=$(( (attempts - 1) % (RETRIES + 1) ))
    if [[ $fix -lt $RETRIES && -n "$phase_sid" ]]; then
      warn "T$nn verification failed, fix-up $((fix + 1))/$RETRIES in the same session"
      claude_call "$(fix_prompt "$nn" "$gatef")" "$log" "$phase_sid" || true
    else
      round=$((round + 1))
      if [[ "$MAX_ROUNDS" -gt 0 && $round -gt $MAX_ROUNDS ]]; then
        mins=$(( ($(date +%s) - start) / 60 ))
        report_row "$nn" "$title" "BLOCKED: check failing" "$mins" "$attempts"
        commit_all "Truck T$nn (WIP, verification failing): $title"
        msg="Truck runner PARKED at T$nn after $MAX_ROUNDS sessions: see ${gatef#$ROOT/} and docs/truck/RUN_REPORT.md. Fix, then re-run (it resumes at T$nn)."
        notify "$msg"; die "$msg"
      fi
      warn "T$nn still failing, starting fresh repair session (round $round, max ${MAX_ROUNDS} where 0 = unlimited)"
      LAST_SID=""; claude_call "$(repair_prompt "$f" "$gatef")" "$log" "" || true
      phase_sid="$LAST_SID"
    fi
  done

  mark_complete "$nn"
  mins=$(( ($(date +%s) - start) / 60 ))
  report_row "$nn" "$title" "done, check passed" "$mins" "$attempts"
  commit_all "Truck T$nn: $title"
  ok "Phase T$nn complete in ${mins} min (turns $RUN_TURNS, API-equivalent \$$RUN_COST)"
  notify "Truck T$nn done: $title ($mins min). Commit $(git rev-parse --short HEAD)"
done

if [[ -z "$ONLY" && "$DRY" != "1" ]]; then
  all=1; for f in $(phase_files); do is_complete "$(phase_num "$f")" || all=0; done
  if [[ $all -eq 1 ]]; then
    ok "ALL TRUCK PHASES COMPLETE. Final report: docs/truck/FINAL_REPORT.md"
    notify "Truck Optimization: ALL PHASES COMPLETE on $(git branch --show-current) @ $(git rev-parse --short HEAD)"
  fi
fi
status
