#!/usr/bin/env bash
# D147 #317 proof: focused cases for schema-compare.sh. Only the exact observed line pair may be tolerated;
# changed arithmetic grouping, NOT grouping, comparisons, function arguments and any other constraint fail.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cmp="$here/schema-compare.sh"
work="$(mktemp -d "${TMPDIR:-/tmp}/proof317-compare.XXXXXX")"
src_line="$(sed -n "s/^TOLERATED_SOURCE='\(.*\)'$/\1/p" "$cmp")"
rst_line="$(sed -n "s/^TOLERATED_RESTORED='\(.*\)'$/\1/p" "$cmp")"
[[ -n "$src_line" && -n "$rst_line" && "$src_line" != "$rst_line" ]] || { echo "could not read the tolerated pair" >&2; exit 1; }
other='    CONSTRAINT proof_other CHECK ((((qty + extra) * rate) > (0)::numeric)),'
base() { printf '%s\n' 'CREATE TABLE public.t (' "$1" "$2" ');'; }
failures=0
expect() { # name, expected exit (0 pass / 1 fail), expected tolerated count, source file, restored file
  local got out
  set +e; out="$(bash "$cmp" "$4" "$5")"; got=$?; set -e
  if [[ "$got" == "$2" && "$out" == "tolerated=$3"* ]]; then echo "ok   $1 (exit $got, $out)"; else echo "FAIL $1 (exit $got, $out)"; failures=$((failures + 1)); fi
}
case_files() { base "$1" "$2" > "$work/$3.src"; base "$4" "$5" > "$work/$3.rst"; }

case_files "$other" "    x int" same "$other" "    x int"
expect "identical schemas" 0 0 "$work/same.src" "$work/same.rst"

case_files "$src_line" "$other" pair "$rst_line" "$other"
expect "the exact observed pair" 0 1 "$work/pair.src" "$work/pair.rst"

case_files "$other" "    x int" arith '    CONSTRAINT proof_other CHECK (((qty + (extra * rate)) > (0)::numeric)),' "    x int"
expect "changed arithmetic parentheses" 1 0 "$work/arith.src" "$work/arith.rst"

case_files '    CONSTRAINT proof_not CHECK ((NOT (a AND b))),' "    x int" notg '    CONSTRAINT proof_not CHECK (((NOT a) AND b)),' "    x int"
expect "changed NOT grouping" 1 0 "$work/notg.src" "$work/notg.rst"

case_files "$src_line" "$other" cmpop "${rst_line/<= 60/<= 61}" "$other"
expect "changed comparison inside the tolerated constraint" 1 0 "$work/cmpop.src" "$work/cmpop.rst"

case_files "$src_line" "$other" farg "${rst_line/char_length(provider) >= 1/char_length(model) >= 1}" "$other"
expect "changed function argument inside the tolerated constraint" 1 0 "$work/farg.src" "$work/farg.rst"

case_files "${src_line/job_assistant_attempts_labels/proof_other_labels}" "$other" othername "${rst_line/job_assistant_attempts_labels/proof_other_labels}" "$other"
expect "same re-association on any other constraint" 1 0 "$work/othername.src" "$work/othername.rst"

case_files "$src_line" "$other" pairplus "$rst_line" '    CONSTRAINT proof_other CHECK (((qty + extra) * rate) >= (0)::numeric),'
expect "tolerated pair plus another changed line" 1 1 "$work/pairplus.src" "$work/pairplus.rst"

case_files "$other" "    x int" half "$rst_line" "    x int"
expect "only the restored half present" 1 0 "$work/half.src" "$work/half.rst"

printf '%s\n%s\n' "$src_line" "$src_line" > "$work/dup.src"; printf '%s\n%s\n' "$rst_line" "$rst_line" > "$work/dup.rst"
expect "pair duplicated" 1 0 "$work/dup.src" "$work/dup.rst"

echo "work files kept in $work"
[[ "$failures" == "0" ]] || { echo "PROOF317 FAIL schema-compare cases: $failures failed" >&2; exit 1; }
echo "PROOF317 PASS schema-compare 10 cases"
