#!/usr/bin/env bash
set -euo pipefail
set -C
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-path-law.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
source verify/compiler.sh

./dx test tests/path.test.dx

# Exercise the same local module before and after shortening each unresolved parent to a dot.
cat std/path.dx > "$work/candidate.dx"
./dx select --source '(replace (form import std/path) (import candidate :as path))' \
  verify/path-law.dx > "$work/probe.dx"
baseline=$(./dx run "$work/probe.dx" ../a)
[[ $baseline == ../a ]] || { printf 'Unexpected unmodified result %s\n' "$baseline" >&2; exit 1; }
./dx select --check --write '(rewrite (exact (prepend ".." 0 2 rest)) (prepend (:use 1) 0 1 (:use 4)) :expect 1)' \
  "$work/candidate.dx" > /dev/null
status=0
diagnostic=$(./dx run "$work/probe.dx" ../a 2>&1) || status=$?
if [[ $status != 1 || $diagnostic != 'path/normalize changed on replay ../a -> ./a -> a' ]]; then
  printf 'Unexpected path law result (%s) %s\n' "$status" "$diagnostic" >&2
  exit 1
fi
printf 'Rejected the mutation because %s\n' "$diagnostic"
