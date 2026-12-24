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

if [[ -z $jobs ]]; then
  jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1)
fi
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

# Collect in request order and finish every child before removing its inputs.
pids=()
failed=0
collect_group() {
  local i=$1 status=0
  wait "${pids[i]}" || status=$?
  cat "$work/$i.out"
  cat "$work/$i.err" >&2
  if (( status )); then
    echo "${names[i]} failed ($status)" >&2
    failed=1
  fi
}

next=0
for i in "${!names[@]}"; do
  if (( i - next >= jobs )); then
    collect_group "$next"
    next=$((next + 1))
  fi
  flag=${flags[i]}
  "$native" || flag=
  bash "${scripts[i]}" ${flag:+"$flag"} > "$work/$i.out" 2> "$work/$i.err" &
  pids+=("$!")
done
while (( next < ${#names[@]} )); do
  collect_group "$next"
  next=$((next + 1))
done
(( ! failed )) || exit 1
echo 'dX command checks passed'
