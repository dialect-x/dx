#!/usr/bin/env bash
# Exercises the installed-command lint examples directly against a checkout.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export PATH="$repo:$PATH"
cd "$repo"
./dx test pkg/analysis/*.test.dx pkg/flow-{lint,source}.test.dx
source "$repo/tests/release-loop.sh"
mkdir "$work/rules"
check_lint_example "$repo/releases/v0.5.0.md"
check_lint_rules "$work/rules"
