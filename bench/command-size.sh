#!/usr/bin/env bash
# Builds each fixture through the ordinary launcher and verifies its output before reporting.
set -euCo pipefail
optimize=0
native=0
for arg in "$@"; do
  case $arg in
    --optimize) optimize=1 ;;
    --native) native=1 ;;
    *) echo 'Usage: bench/command-size.sh [--optimize] [--native]' >&2; exit 2 ;;
  esac
done
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-command-size.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
./dx build bench/command-size.dx -o "$work/driver.wasm"
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y)
driver=("${run[@]}" --dir "$work::." "$work/driver.wasm")
printf 'Hello, world!\n' > "$work/greeting"
: > "$work/empty"
printf 'name\tstage\tbytes\tcodeBytes\tresultBlocks\texports\timports\n' > "$work/report"
measure() {
  local path="$work/$1-$2.wasm" expected=greeting
  if [[ $1 == empty ]]; then expected=empty; fi
  "${run[@]}" "$path" | cmp "$work/$expected" -
  wasm-tools print "$path" | "${driver[@]}" "$1" "$2" "$1-$2.wasm" >> "$work/report"
  if [[ $1 != empty && $1 != hello ]]; then
    if [[ $(wc -c < "$path") != "$(wc -c < "$work/hello-$2.wasm")" ]]; then
      echo "Unused declarations changed the size of $1 at $2" >&2
      exit 1
    fi
  fi
}
for name in empty hello globals unused; do
  entry=$work/$name.dx
  wasm=$work/$name-default.wasm
  "${driver[@]}" "$name" > "$entry"
  ./dx build "$entry" -o "$wasm"
  measure "$name" default
  if [[ $name == empty ]]; then continue; fi
  cmp "$work/hello-default.wasm" "$wasm"
  { echo '(module/exports explicit)'; cat "$entry"; } > "$work/$name-explicit.dx"
  ./dx build "$work/$name-explicit.dx" -o "$work/$name-explicit.wasm"
  cmp "$work/$name-explicit.wasm" "$wasm"
  if (( optimize )); then
    for stage in pruned size; do
      flag=--remove-unused-module-elements
      if [[ $stage == size ]]; then flag=-Oz; fi
      wasm-opt --enable-gc --enable-reference-types --enable-multivalue --enable-tail-call \
        --enable-bulk-memory --enable-sign-ext "$flag" "$wasm" -o "$work/$name-$stage.wasm"
      measure "$name" "$stage"
    done
  fi
done
if (( native )); then
  ./dx build "$work/hello.dx" --format native -o "$work/hello.bin"
  "$work/hello.bin" | cmp "$work/greeting" -
  printf 'Standalone executable bytes %d\n' "$(wc -c < "$work/hello.bin")" >&2
fi
cat "$work/report"
