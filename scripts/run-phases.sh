#!/usr/bin/env bash
# run-phases.sh — drive the build of this project phase by phase with Claude Code in headless mode
# (default model: Sonnet). Each phase: run the agent on phases/NN-*.md → verify with `npm run check`
# → if the check fails, give the failure back to the agent (up to N retries) → commit → (optionally) push.
#
# Usage:
#   scripts/run-phases.sh                 # run every phase not yet marked complete, in order
#   scripts/run-phases.sh --only 3        # run phase 03 only
#   scripts/run-phases.sh --from 2 --to 5 # run phases 02..05
#   scripts/run-phases.sh --push          # git push after each successful phase
#   scripts/run-phases.sh --dry-run       # show what would run, and the prompts, without calling the agent
#   scripts/run-phases.sh --print 4       # print the full prompt for phase 04 (paste it into an interactive session)
#   scripts/run-phases.sh --list          # list phases and their status
#
# Environment overrides:
#   MODEL=sonnet                 model alias or full id (e.g. claude-sonnet-5-5)
#   PERMISSION_MODE=acceptEdits  use bypassPermissions only inside a throwaway container/VM
#   RETRIES=2                    fix-up attempts after a failed `npm run check`
#   BUDGET_USD=                  optional --max-budget-usd per agent call
#   E2E=1                        also run `npm run e2e -- --trace off` as part of the gate (from phase 01)
#   CLAUDE_BIN=claude            path to the Claude Code CLI

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

MODEL="${MODEL:-sonnet}"
PERMISSION_MODE="${PERMISSION_MODE:-acceptEdits}"
RETRIES="${RETRIES:-2}"
BUDGET_USD="${BUDGET_USD:-}"
E2E="${E2E:-0}"
CLAUDE_BIN="${CLAUDE_BIN:-claude}"
LOG_DIR="$ROOT/logs"
PROGRESS="$ROOT/docs/PROGRESS.md"

FROM=0; TO=99; ONLY=""; PUSH=0; DRY=0; FORCE=0; PRINT=""; LIST=0

usage() { sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from) FROM=$((10#$2)); shift 2 ;;
    --to) TO=$((10#$2)); shift 2 ;;
    --only) ONLY=$((10#$2)); shift 2 ;;
    --push) PUSH=1; shift ;;
    --dry-run) DRY=1; shift ;;
    --force) FORCE=1; shift ;;      # re-run phases already marked complete
    --print) PRINT=$((10#$2)); shift 2 ;;
    --list) LIST=1; shift ;;
    -h|--help) usage 0 ;;
    *) echo "Unknown argument: $1" >&2; usage 1 ;;
  esac
done

# Tools the agent may use without prompting (headless mode cannot answer prompts).
ALLOWED_TOOLS=(
  "Read" "Edit" "Write" "Glob" "Grep" "TodoWrite" "WebFetch" "WebSearch"
  "Bash(npm:*)" "Bash(npx:*)" "Bash(node:*)"
  "Bash(git status:*)" "Bash(git diff:*)" "Bash(git log:*)" "Bash(git show:*)"
  "Bash(ls:*)" "Bash(mkdir:*)" "Bash(cp:*)" "Bash(mv:*)" "Bash(rm:*)" "Bash(touch:*)"
  "Bash(cat:*)" "Bash(head:*)" "Bash(tail:*)" "Bash(wc:*)" "Bash(grep:*)" "Bash(find:*)" "Bash(sed:*)"
  "Bash(curl:*)" "Bash(gh api:*)" "Bash(chmod:*)" "Bash(python3:*)"
)

c_blue=$'\e[34m'; c_green=$'\e[32m'; c_red=$'\e[31m'; c_yel=$'\e[33m'; c_off=$'\e[0m'
say()  { printf '%s▶ %s%s\n' "$c_blue" "$*" "$c_off"; }
ok()   { printf '%s✔ %s%s\n' "$c_green" "$*" "$c_off"; }
warn() { printf '%s! %s%s\n' "$c_yel" "$*" "$c_off"; }
die()  { printf '%s✘ %s%s\n' "$c_red" "$*" "$c_off" >&2; exit 1; }

phase_files() { ls "$ROOT"/phases/[0-9][0-9]-*.md 2>/dev/null | sort; }
phase_num()   { basename "$1" | cut -c1-2; }
phase_title() { head -1 "$1" | sed -E 's/^# *Phase [0-9]+ *— *//'; }

is_complete() { # $1 = NN
  awk -v h="## Phase $1" '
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
pat = re.compile(r'(## Phase ' + nn + r'\b.*?)- \[ \] PHASE COMPLETE', re.S)
s2, n = pat.subn(r'\1- [x] PHASE COMPLETE', s, count=1)
if n == 0 and ('## Phase ' + nn) not in s:
    s2 = s.rstrip() + f"\n\n## Phase {nn}\n- [x] PHASE COMPLETE\n"
open(path, 'w').write(s2)
PY
}

build_prompt() { # $1 = phase file
  local f="$1" nn; nn="$(phase_num "$f")"
  cat <<EOF
You are implementing Phase $nn of the "US Elevation Profile" web app in this repository.

Ground rules:
1. First read CLAUDE.md and docs/PLAN.md (the full spec), docs/DECISIONS.md, and docs/PROGRESS.md. Then inspect the
   existing code (src/, tests/) so you build on what earlier phases produced — never rewrite working modules needlessly.
2. Do ONLY Phase $nn, described below. Do not start later phases.
3. Work through every step in order. Use a todo list to track steps. Keep code strictly typed and tested per CLAUDE.md.
4. Before finishing, run \`npm run check\` and make it pass. Run the phase's e2e tests if the phase defines any
   (\`npm run e2e -- --trace off\`; in a cloud container Chromium is pre-installed, never run \`playwright install\` there;
   if Chromium is missing locally run \`npx playwright install chromium\` once).
5. Update docs/PROGRESS.md (add sub-item checkboxes for this phase and tick them) and log every deviation in docs/DECISIONS.md.
6. Do NOT commit or push (PHASE_RUNNER=1): the runner script commits after verifying.
7. If something in the spec is impossible or wrong (API changed, library differs), choose the closest working solution,
   verify it, and record it in docs/DECISIONS.md — don't stop and ask.
8. End with a short summary: what was built, test results, anything deferred.

==================== PHASE $nn SPEC (phases/$(basename "$f")) ====================
$(cat "$f")
EOF
}

run_agent() { # $1 = prompt, $2 = log file
  local args=(-p "$1" --model "$MODEL" --permission-mode "$PERMISSION_MODE" --allowedTools "${ALLOWED_TOOLS[@]}")
  [[ -n "$BUDGET_USD" ]] && args+=(--max-budget-usd "$BUDGET_USD")
  PHASE_RUNNER=1 "$CLAUDE_BIN" "${args[@]}" 2>&1 | tee -a "$2"
  return "${PIPESTATUS[0]}"
}

gate() { # $1 = NN, $2 = log file; returns 0 if the checks pass
  local nn="$1" log="$2" out
  [[ -f package.json ]] || { echo "package.json missing" > "$log.gate"; return 1; }
  if [[ ! -d node_modules ]] || [[ package-lock.json -nt node_modules ]]; then npm ci >>"$log" 2>&1 || npm install >>"$log" 2>&1; fi
  set +e
  out="$(npm run check 2>&1)"; local rc=$?
  if [[ $rc -eq 0 && "$E2E" == "1" && $((10#$nn)) -ge 1 ]]; then
    out+=$'\n'"$(npm run e2e -- --trace off 2>&1)"; rc=$?
  fi
  set -e
  printf '%s\n' "$out" >> "$log"
  printf '%s\n' "$out" | tail -n 150 > "$log.gate"
  return $rc
}

commit_phase() { # $1 = NN, $2 = title
  git add -A
  if git diff --cached --quiet; then warn "Nothing to commit for phase $1"; return 0; fi
  git commit -q -m "Phase $1: $2" -m "Implemented by Claude Code ($MODEL) via scripts/run-phases.sh"
  ok "Committed: Phase $1: $2"
  if [[ "$PUSH" == "1" ]]; then
    local br; br="$(git branch --show-current)"
    for i in 1 2 3 4; do git push -u origin "$br" && break; warn "push failed, retry $i"; sleep $((2**i)); done
  fi
}

# ---------- informational modes ----------
if [[ "$LIST" == "1" ]]; then
  for f in $(phase_files); do nn="$(phase_num "$f")"
    if is_complete "$nn"; then printf '  [x] %s %s\n' "$nn" "$(phase_title "$f")"; else printf '  [ ] %s %s\n' "$nn" "$(phase_title "$f")"; fi
  done; exit 0
fi
if [[ -n "$PRINT" ]]; then
  f="$(ls "$ROOT"/phases/"$(printf '%02d' "$PRINT")"-*.md 2>/dev/null | head -1)"; [[ -n "$f" ]] || die "No phase $PRINT"
  build_prompt "$f"; exit 0
fi

# ---------- preflight ----------
command -v node >/dev/null || die "node is required (v22+)"
command -v npm  >/dev/null || die "npm is required"
command -v python3 >/dev/null || die "python3 is required"
[[ "$DRY" == "1" ]] || command -v "$CLAUDE_BIN" >/dev/null || die "Claude Code CLI not found ($CLAUDE_BIN). Install: npm i -g @anthropic-ai/claude-code"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "Not a git repository"
if [[ -n "$(git status --porcelain)" && "$DRY" != "1" ]]; then
  warn "Working tree is not clean. Uncommitted changes will be included in the next phase commit."
  read -r -p "Continue? [y/N] " a; [[ "$a" =~ ^[Yy]$ ]] || exit 1
fi
mkdir -p "$LOG_DIR"

# ---------- main loop ----------
for f in $(phase_files); do
  nn="$(phase_num "$f")"; n=$((10#$nn)); title="$(phase_title "$f")"
  if [[ -n "$ONLY" ]]; then [[ $n -eq $ONLY ]] || continue
  else [[ $n -ge $FROM && $n -le $TO ]] || continue; fi
  if is_complete "$nn" && [[ "$FORCE" != "1" ]]; then ok "Phase $nn already complete — skipping (use --force to re-run)"; continue; fi

  log="$LOG_DIR/phase-$nn-$(date +%Y%m%d-%H%M%S).log"
  say "Phase $nn — $title  (model: $MODEL, log: ${log#$ROOT/})"
  prompt="$(build_prompt "$f")"
  if [[ "$DRY" == "1" ]]; then printf '%s\n\n' "$prompt" | head -40; echo "…"; continue; fi

  run_agent "$prompt" "$log" || warn "Agent exited non-zero; verifying anyway"

  attempt=0
  until gate "$nn" "$log"; do
    attempt=$((attempt + 1))
    if [[ $attempt -gt $RETRIES ]]; then
      die "Phase $nn failed verification after $RETRIES fix-up attempts. See $log and $log.gate. Fix manually, then re-run: scripts/run-phases.sh --only $n"
    fi
    warn "Verification failed — fix-up attempt $attempt/$RETRIES"
    fix_prompt="You are finishing Phase $nn of this repo (spec: phases/$(basename "$f"); rules: CLAUDE.md).
The verification command failed. Fix the root causes (do not delete or skip tests, do not weaken lint/type rules,
do not disable checks). Then run \`npm run check\` again until it passes. Do NOT commit.

Last lines of the failing output:
\`\`\`
$(cat "$log.gate")
\`\`\`"
    run_agent "$fix_prompt" "$log" || true
  done

  mark_complete "$nn"
  commit_phase "$nn" "$title"
  ok "Phase $nn complete"
done

ok "Done. Status:"; "$0" --list
