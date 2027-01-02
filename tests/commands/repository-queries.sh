#!/usr/bin/env bash
# Compares batched offsets with individual line and column queries in repository sources.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-repository-queries.XXXXXXXX")
source tests/commands/query-fixture.sh
./dx build --compiler "$compiler" tests/fixtures/repository-queries.dx -o "$work/query.wasm"
query=(wasmtime run -W gc=y,function-references=y,tail-call=y "$work/query.wasm")

compare() {
  local path=$1 count=$2 name=${1##*/} offset mode line column answer
  local offsets=() modes=()
  entry=$PWD/$path
  "${query[@]}" plan "$path" "$entry" <"$entry" >"$work/$name.plan"
  while read -r offset mode line column answer; do
    offsets+=("$offset")
    modes+=("$mode")
    printf '%s %s %s\n' "$mode" "$line" "$column" >>"$work/$name.requests"
    printf '%s\n' "$answer" >>"$work/$name.expected"
  done <"$work/$name.plan"
  [[ ${#offsets[@]} == "$count" ]] || false
  standalone type --compiler "$compiler" --with-definition "$entry" --offsets "${offsets[@]}" |
    "${query[@]}" "${modes[@]}" >"$work/$name.batch"
  diff -u "$work/$name.expected" "$work/$name.batch"
  start_checker
  check_replies "$name"
  stop_session
}

# The emoji occupies two UTF-16 units and one scalar column after the CRLF.
printf '; x\r\n🙂 (Err problem)\r\n' | "${query[@]}" plan tools/find-files.dx test >"$work/columns"
printf '%s\n' '13 type 2 8 {"ok":true,"type":"directory/WalkError"}' | cmp - "$work/columns"

compare tools/find-files.dx 1
compare std/map.dx 2
compare std/fold.dx 11
compare std/lookup.dx 6
