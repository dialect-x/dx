#!/usr/bin/env bash
# Exercises the installed-command lint examples directly against a checkout.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export PATH="$repo:$PATH"
cd "$repo"
./dx test support/vendor/analysis/*.test.dx support/flow-{lint,source}.test.dx
source "$repo/tests/release-loop.sh"
mkdir "$work/rules"
check_lint_example "$repo/releases/v0.5.0.md"
check_lint_rules "$work/rules"

# Check the source mappings from the flow example against a live report.
(
  set -- std/map.dx std/cli.dx std/array.dx std/text.dx std/command.dx
  for path in support/check-flow.dx support/flow-source.dx support/vendor/analysis/*.dx; do
    set -- "$@" "${path#support/}=$path"
  done
  ./dx calls --bindings support/check-flow.dx |
    ./dx run --read-dir . support/check-flow.dx "$@"
) >"$work/self"
grep -q '^unit checked ' "$work/self"
grep -q '^encoding checked ' "$work/self"
