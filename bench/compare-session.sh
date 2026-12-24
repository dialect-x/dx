#!/usr/bin/env bash
# Routes one request at a time to independent resident commands.
# Each reply has a separate pipe so a stopped worker cannot leave the driver waiting on its peer.
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
label=${DX_COMPILER:-compiler/lookup.dx}
if [[ -n ${DX_COMPILER-} ]]; then cp -- "$DX_COMPILER" "$work/current.wasm"; fi
if [[ -n ${DX_BASELINE-} ]]; then cp -- "$DX_BASELINE" "$work/previous.wasm"; fi
cd -- "$(dirname -- "$0")/.."
if [[ ! -f $work/current.wasm ]]; then tools/bootstrap.sh --command "$work/current.wasm" lib/dx.wasm; fi
export DX_COMPILER="$work/current.wasm" DX_CACHE_DIR="$work/cache" TMPDIR="$work"
session_worker() {
  local name=$1 compiler=$2
  if [[ $operation == check ]]; then
    exec ./dx check --compiler "$compiler" --stdio "$dir/$entry"
  fi
  exec ./dx build --compiler "$compiler" "${flags[@]}" --stdio "$dir/main.dx" -o "$dir/$name.wasm"
}
relay() {
  local start target request reply session baseline= status=0
  read -r start && [[ $start == start ]] || return 1
  session_worker session "$DX_COMPILER" \
    <"$dir/input" >"$dir/output" &
  session=$!
  exec 3>"$dir/input" 4<"$dir/output"
  if [[ -f $work/previous.wasm ]]; then
    session_worker baseline "$work/previous.wasm" \
      3>&- 4<&- <"$dir/old-input" >"$dir/old-output" &
    baseline=$!
    exec 5>"$dir/old-input" 6<"$dir/old-output"
  fi
  while read -r target request; do
    case $target in
      session) printf '%s\n' "$request" >&3 && IFS= read -r reply <&4 || { status=1; break; } ;;
      baseline) printf '%s\n' "$request" >&5 && IFS= read -r reply <&6 || { status=1; break; } ;;
      *) status=1; break ;;
    esac
    printf '%s\n' "$reply"
  done
  exec 3>&- 4<&-
  if [[ -n $baseline ]]; then exec 5>&- 6<&-; wait "$baseline" || status=1; fi
  wait "$session" || status=1
  return "$status"
}
