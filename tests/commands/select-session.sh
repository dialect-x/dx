#!/usr/bin/env bash
# Checks edits across a UTF-8 read boundary in one selector process.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx selector.XXXXXXXX")
source tests/commands/query-fixture.sh
./dx build --compiler "$compiler" tests/fixtures/select-session.dx -o "$work/expect.wasm"
cd "$work"
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm
cp mixed code.dx
start_session "$query_dx" select --compiler "$compiler" --stdio code.dx
ask matches atoms '(atom x)'
ask matches at '(at 3)'
check preview select --compiler "$compiler" --json '(replace (atom x) longer)' code.dx
cmp mixed code.dx
cp before code.dx
ask matches split '(atom λ)'
cp after code.dx
ask matches both '(form)'
cp bad code.dx
ask_exact invalid '(atom absent)'
cp short code.dx
ask matches one '(form)'
cp after code.dx
ask matches both '(form)'
stop_session
