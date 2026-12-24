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
  local name=$1 count=$2 dir=${4:-$work}
  "${query[@]}" "$name" source >"$dir/$name.dx"
  "${query[@]}" "$name" expected "${3:-$dir/$name.dx}" >"$dir/$name.expected"
  [[ $(wc -l <"$dir/$name.expected") == "$count" ]]
  "${query[@]}" "$name" requests | ./dx check --compiler "$compiler" --stdio "$dir/$name.dx" >"$dir/$name.actual"
  diff -u "$dir/$name.expected" "$dir/$name.actual"
}
check_session local 11
check_session defaults 6 "$(pwd -P)/std/option.dx" <std/option.dx
check_session fields 21
check_session functions 16
./dx type --compiler "$compiler" "$work/functions.dx" 12 5 >"$work/effects"
printf '%s\n' '(-> (-> bool/T bool/T :effects [(row 0)]) bool/T :effects [(row 0)])' | cmp - "$work/effects"
./dx type --compiler "$compiler" "$work/functions.dx" 7 18 >"$work/generic"
printf '%s\n' '(-> i32/T bool/T (p/T i32/T bool/T))' | cmp - "$work/generic"
check_session enum 7
column=$("${query[@]}" enum column)
./dx type --compiler "$compiler" "$work/enum.dx" 2 "$column" >"$work/type"
printf '%s\n' '(-> bool/T i32/T Answer)' | cmp - "$work/type"

for module in left right; do
  "${query[@]}" "$module" source >"$work/$module.dx"
done
check_session uses 12 "$work"
check_session annotations 9 "$work"
# Following an alias stops at its declaration before entering the imported module.
./dx definition --compiler "$compiler" "$work/uses.dx" 4 14 >"$work/alias"
printf '%s:3:13\n' "$work/uses.dx" | cmp - "$work/alias"
column=$("${query[@]}" uses column)
./dx definition --compiler "$compiler" "$work/uses.dx" 5 "$column" >"$work/field"
printf '%s:1:13\n' "$work/right.dx" | cmp - "$work/field"

# The same signature appears on a different line in each imported module.
mkdir "$work/traits"
for module in left right; do
  "${query[@]}" traits "$module" >"$work/traits/$module.dx"
done
check_session traits 12 "$work/traits" "$work/traits"
./dx definition --compiler "$compiler" "$work/traits/traits.dx" 5 7 >"$work/impl"
printf '%s:3:16\n' "$work/traits/traits.dx" | cmp - "$work/impl"
