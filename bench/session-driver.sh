#!/usr/bin/env bash
# Connects a dX benchmark to its resident command after the driver signals readiness.
set -euCo pipefail
driver=$1
shift
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-session.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
if [[ -z ${DX_COMPILER-} ]]; then
  tools/bootstrap.sh --command "$work/compiler.wasm" lib/dx.wasm
  export DX_COMPILER="$work/compiler.wasm"
fi
export DX_CACHE_DIR=${DX_CACHE_DIR:-$work/cache} TMPDIR="$work"
input=$PWD/dx
grants=(--allow-clock --write-dir "$work")
if [[ $driver != test-session ]]; then
  grants+=(--allow-run "$input" --env PATH --env TMPDIR --env DX_COMPILER --env DX_CACHE_DIR)
fi
case $driver in
  eval)
    args=("$@")
    command=(eval "$@" --stdio) ;;
  test-session)
    input=$work/cases.test.dx
    args=("$@")
    command=(test --stdio "$input") ;;
  query-session)
    mode=$1
    entry=$2
    if [[ $mode != file ]]; then cp -- "$entry" "$work/entry.dx"; fi
    args=("$mode" "$entry" "$(pwd -P)/$entry")
    command=(check --stdio "$entry") ;;
  *) exit 2 ;;
esac
mkfifo "$work/replies"
./dx run "${grants[@]}" "bench/$driver.dx" "$input" ${args[@]+"${args[@]}"} <"$work/replies" | {
    read -r start && [[ $start == start ]] || exit 1
    exec ./dx "${command[@]}"
  } >"$work/replies"
cat "$work/report"
