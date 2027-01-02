#!/usr/bin/env bash
# Runs a fresh JSON-RPC service for each stream and checks every reply in order.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
repo=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-selector-rpc.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
./dx build --compiler "$compiler" examples/jsonrpc.dx -o "$work/service.wasm"
for fixture in query replace patch edit; do
  ./dx build --compiler "$compiler" "tests/fixtures/rpc-$fixture.dx" -o "$work/$fixture.wasm"
done
cd "$work"
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
"${engine[@]}" --dir . query.wasm
"${engine[@]}" --dir . replace.wasm
"${engine[@]}" --dir . patch.wasm
for name in table queries replace patch; do
  cat "$name.input" | "${engine[@]}" service.wasm 2>"$name.error" | cat >"$name.actual"
  [[ ! -s $name.error ]] || { cat "$name.error" >&2; exit 1; }
  diff -u "$name.expected" "$name.actual"
done

# Use the service's original ranges to reconstruct the expected file.
client=("${engine[@]}" --dir . edit.wasm)
check_edits() {
  local name=$1 id status query code
  "${client[@]}" prepare "$name" >"$name.cases"
  while read -r id status; do
    cp "$id.source" code.dx
    query=$(<"$id.query")
    code=0
    "$repo/dx" select --compiler "$compiler" --json "$query" "$PWD/code.dx" </dev/null >"$id.preview" 2>|err || code=$?
    cmp "$id.source" code.dx
    if [[ $code != "$status" ]]; then echo "Unexpected preview status $code for $id" >&2; cat err >&2; exit 1; fi
    if [[ $code == 2 ]]; then
      [[ -s err && ! -s $id.preview ]] || false
      continue
    fi
    [[ ! -s err ]] || false
    code=0
    if [[ $name == patch ]]; then
      "$repo/dx" select --compiler "$compiler" --write "$query" code.dx </dev/null >|written 2>|err || code=$?
    else
      "$repo/dx" select --compiler "$compiler" --json --write "$query" "$PWD/code.dx" </dev/null >|written 2>|err || code=$?
      cmp "$id.preview" written
    fi
    if [[ $code != "$status" || -s err ]]; then echo "Unexpected write for $id" >&2; cat err >&2; exit 1; fi
    cmp "$id.edited" code.dx
  done <"$name.cases"
  "${client[@]}" verify "$name"
}
check_edits replace
check_edits patch
