#!/usr/bin/env bash
# Checks the batch planner through the launcher and its standalone command.
set -euCo pipefail
cd -- "$(dirname -- "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

./dx test support/app/batch-plan.test.dx
./dx run support/app/batch-plan.dx --limit 2 --budget 30 10 100 100 1 >"$work/plan"
printf '%s\n' 'finished 0 10' 'stopped 0 30' 'stopped 10 30' queued | cmp - "$work/plan"
./dx build support/app/batch-plan.dx -o "$work/plan.wasm"
run_plan() {
  wasmtime run -W gc=y,function-references=y,tail-call=y "$work/plan.wasm" "$@"
}
run_plan -l 2 -b 10 5 5 0 5 1 >"$work/ties"
printf '%s\n' 'finished 0 5' 'finished 0 5' 'finished 5 5' 'stopped 5 10' 'finished 5 6' | cmp - "$work/ties"

run_plan -l 2 -b 10 --spacing 5 8 1 4 2 0 >"$work/paced"
printf '%s\n' 'finished 0 8' 'finished 5 6' waiting waiting queued | cmp - "$work/paced"

reject_plan() {
  local message=$1 status=0
  shift
  run_plan "$@" >|"$work/out" 2>|"$work/err" || status=$?
  [[ $status == 2 && ! -s $work/out ]]
  printf '%s\n' "batch-plan: $message" "Try 'batch-plan --help' for usage." | cmp - "$work/err"
}
reject_plan "invalid --limit '0', expected an integer in 1..2147483647" -l 0 -b 1 1
reject_plan "invalid --budget '0', expected an integer in 1..2147483647" -l 1 -b 0 1
reject_plan "invalid ms '-1', expected an integer in 0..2147483647" -l 1 -b 1 -- -1
reject_plan "invalid --spacing '-1', expected an integer in 0..2147483647" -l 1 -b 1 -s -1 1
reject_plan 'missing argument <ms>' -l 1 -b 1
