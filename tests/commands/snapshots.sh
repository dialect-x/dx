#!/usr/bin/env bash
# Checks the command's snapshots against the dX analysis library and original source bytes.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx snapshots.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd -P "$work" && pwd)
cd "$repo"
for name in calls bindings; do
  ./dx build --compiler "$compiler" --workspace . "tests/fixtures/snapshot/$name.dx" -o "$work/$name.wasm"
done
cd "$work"
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
run() {
  local name=$1 expected=$2 command=$3 status=0
  shift 3
  "$repo/dx" "$command" --compiler "$compiler" "$@" >"$name.out" 2>"$name.err" || status=$?
  if [[ $status != "$expected" ]]; then cat "$name.err" >&2; exit 1; fi
  if (( expected )); then
    [[ ! -s $name.out ]]
  else
    [[ ! -s $name.err ]] || { cat "$name.err" >&2; exit 1; }
  fi
}
"${engine[@]}" calls.wasm schedule >schedule.dx
"${engine[@]}" calls.wasm timer >timer.dx
run sites 0 calls "$work/schedule.dx"
"${engine[@]}" calls.wasm check <sites.out
printf '\n(fn broken [] i32/T missing)' >>timer.dx
run broken 1 calls "$work/schedule.dx"
printf "%s:3:21: unbound name 'missing'\n" "$work/timer.dx" | cmp - broken.err
run extra 2 calls "$work/schedule.dx" extra
grep -q '^Usage: dx calls ' extra.err

"${engine[@]}" bindings.wasm locals >locals.dx
run bindings 0 bindings "$work/locals.dx"
"${engine[@]}" bindings.wasm check <bindings.out
run detailed 0 bindings --origins "$work/locals.dx"
"${engine[@]}" bindings.wasm origins <detailed.out
run twice 2 bindings --origins --origins "$work/locals.dx"
grep -q '^Usage: dx bindings ' twice.err
run simple 0 calls "$work/locals.dx"
run combined 0 calls --bindings "$work/locals.dx"
simple=$(<simple.out)
[[ $simple == *')' ]]
printf '%s %s)\n' "${simple%)}" "$(<bindings.out)" | cmp - combined.out
run missing 2 calls --bindings
cmp extra.err missing.err

printf '\n(fn broken [] i32/T missing)' >>locals.dx
run invalid 1 bindings "$work/locals.dx"
printf "%s:10:21: unbound name 'missing'\n" "$work/locals.dx" | cmp - invalid.err
run surplus 2 bindings "$work/locals.dx" extra
grep -q '^Usage: dx bindings ' surplus.err
"${engine[@]}" bindings.wasm shorthand >|locals.dx
run shorthand 0 bindings "$work/locals.dx"
"${engine[@]}" bindings.wasm fields <shorthand.out
