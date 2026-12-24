#!/usr/bin/env bash
# Compares range callbacks with the standalone reader on each generated and combined input.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
for name in host corpus; do
  flags=()
  if [[ $name == host ]]; then flags=(--module); fi
  ./dx build --compiler "$compiler" "${flags[@]}" "tests/fixtures/span/$name.dx" -o "$work/$name.wasm"
done
./dx build --compiler "$compiler" --module tools/span.dx -o "$work/span.wasm"
./dx build --compiler "$compiler" compiler/range.dx -o "$work/range.wasm"

engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
client=("${engine[@]}" --preload "reader=$work/host.wasm" --preload "span=$work/span.wasm")
compare() {
  local input=$work/${1//\//-}
  "${engine[@]}" "$work/range.wasm" <"$input.dx" >"$input.json"
  "${client[@]}" "$work/corpus.wasm" <"$input.dx" | cmp - "$input.json"
}

for name in sugar atoms numbers generated empty mixed strings deep; do
  "${client[@]}" "$work/corpus.wasm" example "$name" >"$work/$name.dx"
  compare "$name"
done
"${client[@]}" "$work/corpus.wasm" errors <tests/fixtures/range-errors.json

# The concatenation parses, but each file must also stand alone.
mkdir "$work/fragments"
printf '(' >"$work/fragments/a.dx"
printf ')' >"$work/fragments/b.dx"
printf '(\n)' | "${client[@]}" "$work/corpus.wasm" | cmp - <(printf '[[0,3]]\n')
status=0
"${client[@]}" --dir "$work/fragments::." "$work/corpus.wasm" directory . >"$work/out" 2>"$work/err" || status=$?
[[ $status == 1 && ! -s $work/out ]]
printf './a.dx:1:1: unclosed delimiter, expected )\n' | cmp - "$work/err"

for dir in compiler std tools app tests tests/fixtures; do
  "${client[@]}" --dir . "$work/corpus.wasm" directory "$dir" >"$work/${dir//\//-}.dx"
  compare "$dir"
done
