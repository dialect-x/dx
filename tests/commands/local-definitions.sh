#!/usr/bin/env bash
# Checks types and declaration locations in the resident checker and standalone command.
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
check_session() {
  local name=$1 count=$2
  "${query[@]}" "$name" source >"$work/$name.dx"
  "${query[@]}" "$name" expected "${3:-$work/$name.dx}" >"$work/$name.expected"
  [[ $(wc -l <"$work/$name.expected") == "$count" ]]
  "${query[@]}" "$name" requests | ./dx check --compiler "$compiler" --stdio "$work/$name.dx" >"$work/$name.actual"
  diff -u "$work/$name.expected" "$work/$name.actual"
}
check_session local 11
check_session defaults 6 "$(pwd -P)/std/option.dx" <std/option.dx
check_session fields 21
check_session enum 7
column=$("${query[@]}" enum column)
./dx type --compiler "$compiler" "$work/enum.dx" 2 "$column" >"$work/type"
printf '%s\n' '(-> bool/T i32/T Answer)' | cmp - "$work/type"
