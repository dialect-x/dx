#!/usr/bin/env bash
# Checks ordered directory roots and recovery during a live selector session.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx directory.XXXXXXXX")
source tests/commands/query-fixture.sh
./dx build --compiler "$compiler" tests/fixtures/select-directory.dx -o "$work/expect.wasm"
cd "$work"
session=(select --compiler "$compiler" --stdio)
invalid() {
  invoke 2 "${session[@]}" "$@"
  grep -q '^Usage: dx select ' error
}
invalid
invalid -
invalid --write .
invalid absent.dx --forms

root=$(mktemp -d "$work/session XXXXXX")
cd "$root"
printf '#!/bin/sh\ntouch node-called\nexit 91\n' >node
chmod +x node
export PATH="$root:$PATH"
first=$(mktemp -d "$root/one XXXXXX")
second=$(mktemp -d "$root/two XXXXXX")
one=$first/item.dx
two=$second/item.dx
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . ../expect.wasm "$one" "$two"
printf '(read one)' >"$one"
printf '(read two)' >"$two"
query='(inside (file "item.dx") (form read))'
start_session timeout 15 "$query_dx" "${session[@]}" "$second" "$first" "$second"
ask matches initial "$query"
printf '(' >|"$one"
ask_exact broken "$query"
printf '(read new)' >|"$one"
ask matches recovered "$query"
rm "$two"
ask matches remaining "$query"
rm "$one"
ask matches empty "$query"
printf '(read end)' >"$two"
ask matches restored "$query"
stop_session
[[ ! -e node-called ]]
