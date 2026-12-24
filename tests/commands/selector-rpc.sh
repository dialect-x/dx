#!/usr/bin/env bash
# Runs a fresh JSON-RPC service for each stream and checks every reply in order.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
./dx build --compiler "$compiler" app/jsonrpc.dx -o "$work/service.wasm"
./dx build --compiler "$compiler" tests/fixtures/rpc-query.dx -o "$work/query.wasm"
cd "$work"
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
"${engine[@]}" --dir . query.wasm
for name in table queries; do
  cat "$name.input" | "${engine[@]}" service.wasm >"$name.actual" 2>"$name.error"
  [[ ! -s $name.error ]] || { cat "$name.error" >&2; exit 1; }
  diff -u "$name.expected" "$name.actual"
done
