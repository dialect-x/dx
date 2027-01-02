#!/usr/bin/env bash
# Exercises the report CLI and checks its output with the dX verifier.
set -euCo pipefail
unset CDPATH
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-test-report.XXXXXXXX")
work=$(cd "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR=$work/cache
mkdir "$work/out" "$work/bin"
(( $# == 0 )) || exit 2
printf '%s\n' '#!/bin/sh' 'echo node >> "${0%/*}/calls"' 'exit 45' > "$work/bin/node"
chmod +x "$work/bin/node"
export PATH="$work/bin:$PATH"
tests/run-wasm.sh --list >"$work/out/command"
tests/run-wasm.sh --compiler lib/dx.wasm --list | cmp - "$work/out/command"
tests/run-wasm.sh --adapter lib/dx.wasm --list >"$work/out/adapter"
# Exercise the launcher directly and share one build for the report argument matrix.
./dx build tools/test-report.dx -o "$work/report.wasm"
capture() {
  local name=$1 expected=$2 status=0 out=$work/out/$1 err=$work/empty
  shift 2
  if (( expected )); then out=$work/empty err=$work/out/$name; fi
  "$@" >| "$out" 2>| "$err" || status=$?
  if [[ $status != "$expected" || -s $work/empty ]]; then
    echo "$name returned $status, expected $expected and one output stream" >&2
    cat "$out" "$err" >&2
    exit 1
  fi
}
report() { local name=$1; shift; capture "$name" 0 wasmtime run "$work/report.wasm" "$@"; }
reject() { local name=$1; shift; capture "$name" 2 wasmtime run "$work/report.wasm" "$@"; }

capture greet 0 ./dx run tests/fixtures/cli/greet.dx --version
capture greet-short 2 ./dx run tests/fixtures/cli/greet.dx -V
capture greet-typo 2 ./dx run tests/fixtures/cli/greet.dx --hlep
capture version 0 ./dx run tools/test-report.dx --version
report show-version show --version
report list-version list -V
capture names 0 ./dx run tools/test-report.dx list --format names
query='(column (where (rows Row) area (variant Area Protocols)) name)'
./dx select --json "$query" tools/test-group.dx > "$work/out/selection"
report protocols list --format names protocols
report streams list -fnames streams
report mixed list protocols -fnames streams protocols
report csv list streams
report empty-filter list streams --filter=
report help -h
report help-long --help
report list-help list -h
report list-help-long list --help
report show-help show --help
capture complete-list 0 ./dx run tools/test-report.dx --dx-complete list pr
report complete-repeat --dx-complete list streams pr
report complete-show --dx-complete show jsonr
report trailing list protocols -fnames
report filtered -fnames list protocols -sweb
report name --format names show csv
report description show csv
report override -fnames show csv --format=description
report row show csv -fcsv
reject version-value --version=oops
reject version-literal show -- --version
reject area list unknown
reject extra-area list streams unknown
reject missing
reject unknown unknown
reject filter -s list
reject show-filter show -s
reject group show
capture literal 2 ./dx run tools/test-report.dx show -- --help
reject absent show absent
reject bad-format -fbad list
reject bad-local list -fbad
reject after-end -- show -fnames
reject command-typo lsit
reject option-typo list --fomrat=names
reject filter-typo list --filtr
reject show-typo show --filtr
reject global-typo --filtr list
./dx build verify/test-report.dx -o "$work/verify.wasm"
wasmtime run --dir "$work/out::." "$work/verify.wasm"
[[ ! -e $work/bin/calls ]] || false
