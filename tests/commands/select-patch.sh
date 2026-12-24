#!/usr/bin/env bash
# Checks each patch twice and replays its JSON preview against the original source.
set -euCo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
(cd "$repo" && ./dx build --compiler "$compiler" tests/fixtures/select-patch.dx -o "$work/fixture.wasm")
fixture=(wasmtime run -W gc=y,function-references=y,tail-call=y --dir . fixture.wasm)
path=$work/code.dx
"${fixture[@]}" prepare "$path" >cases
[[ -s cases ]]

attempt() {
  local status=0
  "$repo/dx" select --compiler "$compiler" --json "$@" "$query" "$path" </dev/null >|out 2>|err || status=$?
  if [[ $status != "$expected" ]] || ! cmp "$id.error" err; then
    printf 'Patch %s returned %s instead of %s\n' "$id" "$status" "$expected" >&2
    cat err >&2
    exit 1
  fi
  if (( expected == 0 )); then [[ -s out ]]; else [[ ! -s out ]]; fi
}

while read -r id expected; do
  query=$(<"$id.query")
  cp "$id.input" code.dx
  attempt
  cmp "$id.input" code.dx
  mv out "$id.preview"
  attempt --write
  cmp "$id.preview" out
  cmp "$id.expected" code.dx
done <cases
"${fixture[@]}" replay "$path"
