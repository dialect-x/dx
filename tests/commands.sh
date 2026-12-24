#!/usr/bin/env bash
set -euo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
# Send the whole request to the full runner if any group or option needs it.
(( $# )) || exec node "$repo/tests/commands.mjs"
original=("$@")
full_suite() {
  exec node "$repo/tests/commands.mjs" "${original[@]}"
}

unset DX_COMPILER
native=false
timings=false
jobs=
names=()
scripts=()
flags=()
select_script() {
  local name script flag seen
  for seen in "${names[@]-}"; do
    [[ $seen != "$1" ]] || return 0
  done
  while read -r name script flag; do
    [[ $name == "$1" ]] || continue
    names+=("$name")
    scripts+=("$script")
    flags+=("$flag")
    return 0
  done < "$repo/tests/command-scripts.txt"
  return 1
}

while (( $# )); do
  case $1 in
    --native) native=true ;;
    --timings) timings=true ;;
    --compiler|--compiler=*)
      if [[ $1 == --compiler ]]; then shift; compiler=${1-}; else compiler=${1#*=}; fi
      if [[ ! -f $compiler ]]; then
        echo '--compiler requires a standalone compiler file' >&2
        exit 2
      fi
      [[ $compiler == /* ]] || compiler=$PWD/$compiler
      export DX_COMPILER=$compiler ;;
    --jobs|--jobs=*)
      if [[ $1 == --jobs ]]; then shift; jobs=${1-}; else jobs=${1#*=}; fi
      if [[ $jobs == 0 ]]; then
        echo '--jobs requires a positive integer' >&2
        exit 2
      fi
      [[ $jobs =~ ^[1-9][0-9]{0,14}$ ]] || full_suite ;;
    -*|'') full_suite ;;
    *) select_script "$1" || full_suite ;;
  esac
  shift
done
(( ${#names[@]} )) || full_suite

work=$(mktemp -d)
work=$(cd "$work" && pwd)
trap 'wait || true; rm -rf -- "$work"' EXIT
cd "$repo"
if [[ -z ${DX_COMPILER-} ]]; then
  if [[ ! -f lib/dx.wasm ]]; then
    echo 'Missing compiler seed. Run tools/seed.sh or pass --compiler FILE.wasm.' >&2
    exit 1
  fi
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$work/dx.wasm"
  export DX_COMPILER=$work/dx.wasm
fi
export DX_CACHE_DIR=$work/cache

run_group() {
  local i=$1 flag=${flags[$1]}
  "$native" || flag=
  bash "${scripts[i]}" ${flag:+"$flag"}
}

source "$repo/tests/group-runner.sh"
if "$timings"; then
  source "$repo/tests/command-time.sh"
  TIMEFORMAT='%2R'
  # Preserve live diagnostics while capturing only the shell's elapsed time.
  { time run_groups 2>&4; } 4>&2 2> "$work/total"
  report_command_time total "$(< "$work/total")"
else
  TIMEFORMAT=
  run_groups
fi
(( ! failed )) || exit 1
echo 'dX command checks passed'
