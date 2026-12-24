#!/usr/bin/env bash
# Checks file filtering, JSON projection and verbatim library targets.
set -euo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
root=$(mktemp -d "$work/tree views XXXXXX")
(cd "$repo" && ./dx build --compiler "$compiler" tests/fixtures/select-tree.dx -o "$work/expect.wasm")
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm "$root"
mkdir "$root/nested" "$root/.hidden"
printf '(' >"$root/bad.dx"
printf '(' >"$root/.hidden/tool.dx"
ln -s "$root" "$root/nested/loop"
tool=$root/nested/tool.dx
data=$root/nested/data.json
manifest=$root/nested/dx.lib
cp tool "$tool"
cp data "$data"

matches() {
  local expected=$1
  shift
  invoke 0 "$(<"$expected")"$'\n' /dev/null select --compiler "$compiler" "$@" "$root"
  [[ ! -s err ]] || { cat err >&2; exit 1; }
}
reject() {
  local diagnostic=$1
  shift
  invoke 2 '' /dev/null select --compiler "$compiler" "$@"
  printf '%s\n' "$diagnostic" | diff -u - err
}

matches paths --json '(file)'
matches imports --json '(inside (file "tool.dx") (form import))'
reject 'Cannot write a directory, link or stream' --json --write '(replace (form import) 1)' "$root"
cmp tool "$tool"
matches fields --json '(inside (file "data.json") (form field "x"))'
reject 'JSON views are read-only' --write '(replace (form field) 1)' "$data"
cmp data "$data"

cp manifest "$manifest"
matches target --forms '(inside (file "dx.lib") (form target))'
reject '--forms requires a read-only query without --json' --json --forms '(file)' "$root"
reject '--forms requires a read-only query' --write --forms '(replace (form target) x)' "$manifest"
cmp manifest "$manifest"
