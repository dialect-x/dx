#!/usr/bin/env bash
# Exercises the public resident checker, using one session for every timed edit.
set -euCo pipefail
mode=default
if [[ $# == 1 && $1 == --ignored ]]; then
  mode=$1
elif (( $# )); then
  echo 'Usage: bench/effect.sh [--ignored]' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-effect.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
entry=$work/cycle.dx
for variant in plain bound; do
  annotation=
  if [[ $variant == bound ]]; then annotation=':effects []'; fi
  cat >| "$entry" <<DX
(import std/cli)
(import std/text)
(fn edit [(s text/T)] text/T $annotation (text/replace s "a" "b"))
(fn main [] unit/T (cli/print (edit "abc")))
DX
  ./dx build "$entry" -o "$work/$variant.wasm"
done
cmp "$work/plain.wasm" "$work/bound.wasm"
bytes=$(wc -c < "$work/plain.wasm")
runner=(./dx run --allow-clock --write-dir "$work" bench/effect.dx)
"${runner[@]}" initial >| "$entry"
mkfifo "$work/replies"
: > "$work/report"
"${runner[@]}" "$mode" "$((bytes))" "${DX_BENCH_HOST:-$HOSTNAME}" < "$work/replies" | ./dx check --stdio "$entry" > "$work/replies"
cat "$work/report"
