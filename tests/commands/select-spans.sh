#!/usr/bin/env bash
# Compares resident matches with written ranges and the standalone span tool.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
repo=$PWD
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
for module in tests/fixtures/span/host tools/span; do
  ./dx build --compiler "$compiler" --module "$module.dx" -o "$work/${module##*/}.wasm"
done
./dx build --compiler "$compiler" tests/fixtures/span/selection.dx -o "$work/client.wasm"
./dx build --compiler "$compiler" tools/select-span.dx -o "$work/select-span.wasm"
cd "$work"
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
client=("${engine[@]}" --preload reader=host.wasm --preload span=span.wasm client.wasm)
"${client[@]}" names >names
[[ -s names ]]
while IFS= read -r name; do
  "${client[@]}" source "$name" >|code.dx
  "${client[@]}" queries "$name" >|queries
  [[ -s queries ]]
  "$repo/dx" select --compiler "$compiler" --stdio code.dx <queries >|replies
  "${client[@]}" check "$name" <replies >|expected
  # Label every response so an empty result cannot absorb a neighboring match.
  while IFS= read -r query; do
    printf '%s\n' "$query"
    cat code.dx | "${engine[@]}" select-span.wasm "$query"
  done <queries >|actual
  diff -u expected actual
done <names
