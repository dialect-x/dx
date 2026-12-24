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
./dx build --compiler "$compiler" --workspace . tests/fixtures/snapshot/calls.dx -o "$work/calls.wasm"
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
