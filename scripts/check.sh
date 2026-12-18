#!/usr/bin/env bash
# All checks a change must pass before it joins main, in one command: `corepack pnpm check`.
# Runs every check, also after a failure, then lists what failed. Exit 0: all passed. Exit 1: at least
# one failed.
#
# Works from a fresh clone after `corepack pnpm install --frozen-lockfile`, on macOS and Linux.
# No device, no network. Not here, because they need more than a clone:
#   - a simulator, an emulator or a live server (device QA; the `int` and `api` tests that jest skips);
#   - `pnpm test:identity-upload-daemon`: it links against a built VerusCoin checkout next to this one.
#
#   CHECK_ONLY=name  run one check: patches, lint, a11y or test.

set -u
cd "$(dirname "$0")/.."

LOGS="$(mktemp -d "${TMPDIR:-/tmp}/valu-check.XXXXXX")"
FAILED=()

# `timeout` is not on a stock macOS. Without it a check runs with no limit.
limit() {
  local seconds=$1
  shift
  if command -v timeout >/dev/null 2>&1; then
    timeout "$seconds" "$@"
  elif command -v gtimeout >/dev/null 2>&1; then
    gtimeout "$seconds" "$@"
  else
    "$@"
  fi
}

run() {
  local name=$1 seconds=$2
  shift 2
  if [ -n "${CHECK_ONLY:-}" ] && [ "$CHECK_ONLY" != "$name" ]; then
    return
  fi
  local log="$LOGS/$name.log" start=$SECONDS code
  printf '%-16s ' "$name"
  limit "$seconds" "$@" >"$log" 2>&1
  code=$?
  if [ "$code" -eq 0 ]; then
    echo "PASS  $((SECONDS - start)) s"
  else
    if [ "$code" -eq 124 ]; then
      echo "FAIL  over the limit of $seconds s"
    else
      echo "FAIL  exit $code, $((SECONDS - start)) s"
    fi
    FAILED+=("$name")
  fi
}

run patches 120 node scripts/check-patches.js
run lint 600 corepack pnpm lint
run a11y 900 corepack pnpm a11y
run test 1500 corepack pnpm exec jest --ci

echo
if [ "${#FAILED[@]}" -eq 0 ]; then
  echo "Checks passed."
  rm -rf "$LOGS"
  exit 0
fi

for name in "${FAILED[@]}"; do
  if [ -f "$LOGS/$name.log" ]; then
    echo "----- $name: last 40 lines of $LOGS/$name.log"
    tail -n 40 "$LOGS/$name.log"
    echo
  fi
done
echo "Checks failed: ${FAILED[*]}. Full logs: $LOGS" >&2
exit 1
