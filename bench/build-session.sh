#!/usr/bin/env bash
# Keeps each resident compiler connected for both dependency workloads.
set -euCo pipefail
if (( $# > 1 )) || [[ ! ${1-7} =~ ^[1-9][0-9]*$ || ! ${1-7} =~ [13579]$ ]]; then
  echo 'Usage: bench/build-session.sh [ODD_ROUNDS]' >&2
  exit 2
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
label=${DX_COMPILER:-compiler/lookup.dx}
if [[ -n ${DX_COMPILER-} ]]; then cp -- "$DX_COMPILER" "$work/current.wasm"; fi
if [[ -n ${DX_BASELINE-} ]]; then cp -- "$DX_BASELINE" "$work/previous.wasm"; fi
cd -- "$(dirname -- "$0")/.."
if [[ ! -f $work/current.wasm ]]; then tools/bootstrap.sh --command "$work/current.wasm" lib/dx.wasm; fi
export DX_COMPILER="$work/current.wasm" DX_CACHE_DIR="$work/cache" TMPDIR="$work"
relay() {
  local start target reply session baseline= status=0
  read -r start && [[ $start == start ]] || return 1
  ./dx build --compiler "$DX_COMPILER" "${flags[@]}" --stdio "$dir/main.dx" -o "$dir/session.wasm" \
    <"$dir/input" >"$dir/output" &
  session=$!
  exec 3>"$dir/input" 4<"$dir/output"
  if [[ -f $work/previous.wasm ]]; then
    ./dx build --compiler "$work/previous.wasm" "${flags[@]}" --stdio "$dir/main.dx" -o "$dir/baseline.wasm" \
      3>&- 4<&- <"$dir/old-input" >"$dir/old-output" &
    baseline=$!
    exec 5>"$dir/old-input" 6<"$dir/old-output"
  fi
  while read -r target; do
    case $target in
      session) echo build >&3 && IFS= read -r reply <&4 || { status=1; break; } ;;
      baseline) echo build >&5 && IFS= read -r reply <&6 || { status=1; break; } ;;
      *) status=1; break ;;
    esac
    printf '%s\n' "$reply"
  done
  exec 3>&- 4<&-
  if [[ -n $baseline ]]; then exec 5>&- 6<&-; wait "$baseline" || status=1; fi
  wait "$session" || status=1
  return "$status"
}
for mode in command module; do
  dir="$work/$mode"
  mkdir "$dir"
  mkfifo "$dir"/{replies,input,output,old-input,old-output}
  flags=()
  if [[ $mode == module ]]; then flags+=(--module); fi
  ./dx run --allow-clock --write-dir "$dir" --allow-run "$PWD/dx" \
    --env PATH --env TMPDIR --env DX_COMPILER --env DX_CACHE_DIR \
    bench/build-session.dx "$PWD/dx" "$dir" "$DX_COMPILER" "$label" "$mode" "${1-7}" "${DX_BASELINE:+compare}" \
    <"$dir/replies" | relay >"$dir/replies"
done
cat "$work"/{command,module}/report
