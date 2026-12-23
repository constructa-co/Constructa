#!/usr/bin/env bash
# D147 #317 proof: compare the normalised schema dump of the source with the restored copy.
#   schema-compare.sh SOURCE.sql RESTORED.sql  -> exit 0 if equivalent, 1 if not; prints tolerated=N
# Every line must match exactly, with ONE bounded exception observed on 1 Dec 2026 (local PG17 run3/run4):
# PostgreSQL re-prints job_assistant_attempts_labels after a dump/restore round trip with one redundant
# pair of AND parentheses removed. The exception applies only to that exact source line paired with that
# exact restored line, each present exactly once; nothing else is normalised.
set -euo pipefail
[[ $# -eq 2 && -f "$1" && -f "$2" ]] || { echo "usage: schema-compare.sh SOURCE.sql RESTORED.sql" >&2; exit 2; }
TOLERATED_SOURCE='    CONSTRAINT job_assistant_attempts_labels CHECK ((((char_length(provider) >= 1) AND (char_length(provider) <= 60)) AND ((char_length(model) >= 1) AND (char_length(model) <= 100)) AND ((char_length(approval_ref) >= 1) AND (char_length(approval_ref) <= 200)))),'
TOLERATED_RESTORED='    CONSTRAINT job_assistant_attempts_labels CHECK (((char_length(provider) >= 1) AND (char_length(provider) <= 60) AND ((char_length(model) >= 1) AND (char_length(model) <= 100)) AND ((char_length(approval_ref) >= 1) AND (char_length(approval_ref) <= 200)))),'
token='__PROOF317_TOLERATED_job_assistant_attempts_labels__'
src_hits="$(grep -cxF -- "$TOLERATED_SOURCE" "$1" || true)"
rst_hits="$(grep -cxF -- "$TOLERATED_RESTORED" "$2" || true)"
tolerated=0
if [[ "$src_hits" == "1" && "$rst_hits" == "1" ]]; then
  tolerated=1
elif [[ "$src_hits" != "0" || "$rst_hits" != "0" ]]; then
  # Only half of the pair is present (or a line is duplicated): no exception at all.
  tolerated=0
fi
swap() { # $1 file, $2 exact line to replace with the token when tolerated
  if [[ "$tolerated" == "1" ]]; then
    # The line is passed through the environment, not -v, so awk applies no escape processing to it.
    PROOF317_LINE="$2" PROOF317_TOKEN="$token" awk '$0 == ENVIRON["PROOF317_LINE"] { print ENVIRON["PROOF317_TOKEN"]; next } { print }' "$1"
  else
    cat "$1"
  fi
}
if diff <(swap "$1" "$TOLERATED_SOURCE") <(swap "$2" "$TOLERATED_RESTORED") > /dev/null; then
  echo "tolerated=$tolerated"
  exit 0
fi
echo "tolerated=$tolerated (schemas differ on other lines)"
exit 1
