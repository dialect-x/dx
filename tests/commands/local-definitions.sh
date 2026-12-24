#!/usr/bin/env bash
# Checks shadowed locals, captures and function aliases in one checker session.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
./dx build --compiler "$compiler" tests/fixtures/local-definitions.dx -o "$work/query.wasm"
query=(wasmtime run -W gc=y,function-references=y,tail-call=y "$work/query.wasm")
"${query[@]}" source >"$work/local.dx"
"${query[@]}" expected "$work/local.dx" >"$work/expected"
[[ $(wc -l <"$work/expected") == 11 ]]
"${query[@]}" requests | ./dx check --compiler "$compiler" --stdio "$work/local.dx" >"$work/actual"
diff -u "$work/expected" "$work/actual"
