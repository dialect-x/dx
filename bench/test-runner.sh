#!/usr/bin/env bash
# Uses one isolated checkout, compiler cache and engine cache per comparison.
set -euCo pipefail
cd -- "$(dirname -- "$0")/.."
root=$PWD
samples=${1-3}
if [[ ! $samples =~ ^[0-9]+$ ]]; then
  echo 'Usage: bench/test-runner.sh [ODD_SAMPLES [WORKERS ...]]' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-test-runner.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
copy=$work/checkout
mkdir -p "$copy/lib" "$work/home" "$work/tmp"
inventory() (
  cd -- "$1"
  find . \( -name '.*' ! -name . -o -name node_modules -o -name _build \) -prune -o \
    -type f -name '*.test.dx' -print0 | LC_ALL=C sort -z
)
inventory "$root" >"$work/expected"
cp -R dx std tools support verify bench compiler tests "$copy/"
cp lib/{dx.wasm,build-host} "$copy/lib/"
inventory "$copy" >"$work/actual"
cmp "$work/expected" "$work/actual" || { echo 'Incomplete test checkout' >&2; exit 1; }
files=$(tr -cd '\0' <"$work/actual" | wc -c)
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache" TMPDIR="$work/tmp"
"$copy/tools/test-host.sh"
export HOME="$work/home" XDG_CACHE_HOME="$work/home/.cache" XDG_CONFIG_HOME="$work/home/.config"
cd -- "$copy"
"$root/dx" run --allow-clock --allow-run "$copy/dx" --write-dir "$copy" \
  --env PATH --env HOME --env TMPDIR --env DX_CACHE_DIR --env XDG_CACHE_HOME --env XDG_CONFIG_HOME \
  "$root/bench/test-runner.dx" "$copy/dx" "$files" "$@" >"$work/report"
# Every diagnostic edit must produce a different compiler even if the test output agrees.
configurations=2
if (( $# > 1 )); then configurations=$(($# - 1)); fi
images=$(sha256sum "$DX_CACHE_DIR"/dx-compiler-v1/*.wasm | cut -c1-64 | sort -u | wc -l)
if (( images != 1 + 10#$samples * configurations )); then
  echo 'Expected a distinct compiler for the baseline and each diagnostic edit' >&2
  exit 1
fi
cat "$work/report"
