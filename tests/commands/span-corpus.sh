#!/usr/bin/env bash
# Compares range callbacks with the standalone reader on each generated and combined input.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-span-corpus.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
build=(./dx build --compiler "$compiler")
"${build[@]}" --module tests/fixtures/span/host.dx -o "$work/host.wasm"
"${build[@]}" tests/fixtures/span/corpus.dx -o "$work/corpus.wasm"
"${build[@]}" --module tools/span.dx -o "$work/span.wasm"
"${build[@]}" compiler/range.dx -o "$work/range.wasm"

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

# A moved source tree should identify the missing input before any range comparison.
mkdir "$work/empty-dir"
for path in missing empty-dir; do
  status=0
  "${client[@]}" --dir "$work::." "$work/corpus.wasm" directory "$path" >"$work/$path.out" 2>"$work/$path.err" || status=$?
  [[ $status == 1 && ! -s $work/$path.out ]] || exit 1
done
printf 'missing: cannot list corpus directory\n' | cmp - "$work/missing.err"
printf 'empty-dir: no dX sources in corpus directory\n' | cmp - "$work/empty-dir.err"

# The concatenation parses, but each file must also stand alone.
mkdir "$work/fragments"
printf '(' >"$work/fragments/a.dx"
printf ')' >"$work/fragments/b.dx"
printf '(\n)' | "${client[@]}" "$work/corpus.wasm" | cmp - <(printf '[[0,3]]\n')
status=0
"${client[@]}" --dir "$work/fragments::." "$work/corpus.wasm" directory . >"$work/out" 2>"$work/err" || status=$?
[[ $status == 1 && ! -s $work/out ]] || exit 1
printf './a.dx:1:1: unclosed delimiter, expected )\n' | cmp - "$work/err"

for dir in compiler std tools examples tests tests/fixtures; do
  "${client[@]}" --dir . "$work/corpus.wasm" directory "$dir" >"$work/${dir//\//-}.dx"
  compare "$dir"
done
