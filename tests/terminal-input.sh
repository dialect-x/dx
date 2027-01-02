#!/usr/bin/env bash
# Exercises scoped terminal editing with a separate pipe for command input.
set -euCo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-terminal.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
testcase=$repo/tests/fixtures/cli/terminal.dx
driver=$repo/tests/fixtures/cli/terminal-input.py
run=("$repo/dx" run)
if "$repo/dx" build --allow-terminal "$testcase" -o refused.wasm 2>refused; then exit 1; fi
grep -Fq 'Configure grants' refused
[[ ! -e refused.wasm ]] || false
"$repo/dx" build --allow-terminal "$testcase" --format native -o interactive
"$repo/dx" build --allow-run /bin/cat "$testcase" --format native -o ungranted
python3 -IS "$driver" --batch denied "$PWD/ungranted"
python3 -IS "$driver" --batch unavailable "$PWD/interactive"
python3 -IS "$driver" --native "$PWD/interactive"
python3 -IS "$driver" --stress "$PWD/interactive"
python3 -IS "$driver" "${run[@]}" --allow-terminal "$testcase"
python3 -IS "$driver" --batch denied "${run[@]}" --allow-run /bin/cat "$testcase"

# The project accepts only recognized reports into history.
"$repo/dx" example tasks 'sample project'
(
  cd 'sample project'
  python3 -IS "$driver" --tasks "${run[@]}" --allow-terminal --allow-run /usr/bin/sort \
    --allow-run /usr/bin/uniq --write-dir . . 2> prompt-errors || { cat prompt-errors >&2; exit 1; }
  grep -Fxq 'Choose list, duplicates, save or quit.' prompt-errors || { cat prompt-errors >&2; exit 1; }
  printf 'Ada\nLin\nSam\n' | cmp - data/report.txt
)

# Select the project from an unrelated directory with its own report data.
filter="$PWD/name filter"
"$repo/dx" build "sample project/name.dx" --format native -o "$filter"
python3 -IS "$repo/tests/fixtures/cli/job-control.py" tasks "${run[@]}" --allow-terminal --write-dir . \
  --allow-run /usr/bin/sort --allow-run /usr/bin/uniq --allow-run "$filter" \
  --project "$PWD/sample project" --target tasks jobs "$filter"

# Build an installed runner and check that cached commands receive fresh grants.
mkdir -p runner/lib
cp -- "${DX_COMPILER:-$repo/lib/dx.wasm}" runner/lib/dx.wasm
cp -R -- "$repo"/{dx,compiler,std,tools} runner/
bash runner/tools/build-host.sh
export WASMTIME_C_API="$work/absent" CC=false DX_CACHE_DIR="$work/installed"
python3 -IS "$driver" "$PWD/runner/dx" run --allow-terminal "$testcase"
run=("$PWD/runner/dx" run --source-map --read-dir . --allow-run /bin/cat --env DX_TERMINAL_TEST)
export DX_TERMINAL_TEST=visible
python3 -IS "$driver" --batch denied "${run[@]}" "$testcase"
python3 -IS "$driver" "${run[@]}" --allow-terminal "$testcase"
python3 -IS "$driver" --batch denied "${run[@]}" "$testcase"
echo 'Verified terminal permissions in native, source and installed commands'
