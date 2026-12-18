#!/usr/bin/env bash
set -euo pipefail
set -C
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"

./dx test tests/path.test.dx

# Exercise the same local module before and after dropping the stack reversal.
cat std/path.dx > "$work/candidate.dx"
./dx select --source '(replace (form import std/path) (import candidate :as path))' \
  verify/path-law.dx > "$work/probe.dx"
baseline=$(./dx run "$work/probe.dx" ../a)
[[ $baseline == ../a ]] || { printf 'Unexpected unmodified result %s\n' "$baseline" >&2; exit 1; }
call='(child (form array/of-list) (form list/reverse))'
stack=$(./dx select --forms "(name $call)" "$work/candidate.dx")
if [[ -z $stack || $stack == *$'\n'* ]]; then
  echo 'Expected one stack reversal in std/path.dx' >&2
  exit 1
fi
./dx select --write "(replace $call $stack)" "$work/candidate.dx" > /dev/null
status=0
diagnostic=$(./dx run "$work/probe.dx" ../a 2>&1) || status=$?
if [[ $status != 1 || $diagnostic != 'path/normalize changed on replay ../a -> a/.. -> .' ]]; then
  printf 'Unexpected path law result (%s) %s\n' "$status" "$diagnostic" >&2
  exit 1
fi
printf 'Rejected the mutation because %s\n' "$diagnostic"
