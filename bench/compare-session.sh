#!/usr/bin/env bash
# Routes requests one at a time so both workers can write replies directly to the same reader.
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-compare-session.XXXXXXXX")
# Diagnostics name physical paths and macOS reaches its temporary directory through a symlink.
work=$(cd -- "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
label=${DX_COMPILER:-compiler/lookup.dx}
if [[ -n ${DX_COMPILER-} ]]; then cp -- "$DX_COMPILER" "$work/current.wasm"; fi
if [[ -n ${DX_BASELINE-} ]]; then cp -- "$DX_BASELINE" "$work/previous.wasm"; fi
cd -- "$(dirname -- "$0")/.."
if [[ ! -f $work/current.wasm ]]; then tools/bootstrap.sh --command "$work/current.wasm" lib/dx.wasm; fi
export DX_COMPILER="$work/current.wasm" DX_CACHE_DIR="$work/cache" TMPDIR="$work"
session_worker() {
  local name=$1 compiler=$2 status=0
  case $operation in
    check) ./dx check --compiler "$compiler" --stdio "$dir/$entry" || status=$? ;;
    build) ./dx build --compiler "$compiler" ${flags[@]+"${flags[@]}"} --stdio "$dir/$entry" -o "$dir/$name.wasm" || status=$? ;;
    query) "$runtime" "${engine[@]}" "$compiler" --std-preopen --entry lookup.dx session || status=$? ;;
  esac
  # Wake the driver if a worker exits without replying while its peer still owns the pipe.
  # After normal shutdown the reader has already closed its end.
  trap '' PIPE
  printf '\n' 2>/dev/null || :
  return "$status"
}
relay() {
  local start target request session baseline= status=0
  read -r start && [[ $start == start ]] || return 1
  session_worker session "$DX_COMPILER" <"$dir/input" &
  session=$!
  exec 3>"$dir/input"
  if [[ -f $work/previous.wasm ]]; then
    session_worker baseline "$work/previous.wasm" 3>&- <"$dir/old-input" &
    baseline=$!
    exec 5>"$dir/old-input"
  fi
  while read -r target request; do
    case $target in
      sample) sample_worker "$request" </dev/null 3>&- || { status=1; break; } ;;
      session) printf '%s\n' "$request" >&3 || { status=1; break; } ;;
      baseline) printf '%s\n' "$request" >&5 || { status=1; break; } ;;
      *) status=1; break ;;
    esac
  done
  exec 3>&-
  if [[ -n $baseline ]]; then exec 5>&-; wait "$baseline" || status=1; fi
  wait "$session" || status=1
  return "$status"
}
