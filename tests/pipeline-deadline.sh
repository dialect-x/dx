#!/usr/bin/env bash
# Exercises a single monotonic deadline through launch, capture and all stage exits.
set -euCo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-pipeline-deadline.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
fixture="$repo/tests/fixtures/cli/pipeline-deadline.dx"
driver="$repo/tests/fixtures/cli/pipeline-deadline.py"
python=$(python3 -IS -c 'import sys; print(sys.executable)')
flags=(--read-dir "$work/grant" --allow-run /bin/sh --allow-run "$python")
mkdir -p grant/reports
printf ok >grant/reports/source
"$repo/dx" build "${flags[@]}" "$fixture" --format native -o deadline
./deadline reports >result
printf XokXok | cmp - result
"$repo/dx" run "${flags[@]}" "$fixture" reports >source-result
cmp result source-result
python3 -IS "$driver" wait,writer,stream,overflow,scope,drain,flood,late,pipe,inner ./deadline
python3 -IS "$driver" wait,overflow,scope,drain,flood,late "$repo/dx" run "${flags[@]}" "$fixture"
