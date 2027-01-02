#!/usr/bin/env bash
# Runs effect models through standalone source inspections.
set -euCo pipefail
unset CDPATH DX_COMPILER
usage() {
  echo 'Usage: verify/effect.sh [--compiler FILE.wasm] [--jobs N] [--list | --mutate] [--model NAME ...]' >&2
  exit 2
}
compiler=
limit=
list=no
mutate=no
models=()
while (( $# )); do
  case $1 in
    --compiler)
      [[ -z $compiler && -f ${2-} ]] || usage
      compiler=$2
      [[ $compiler == /* ]] || compiler=$PWD/$compiler
      ;;
    --jobs)
      [[ -z $limit && ${2-} =~ ^[1-9][0-9]{0,8}$ ]] || usage
      limit=$2
      ;;
    --mutate)
      [[ $list == no ]] || usage
      mutate=yes
      shift
      continue
      ;;
    --list)
      [[ $mutate == no ]] || usage
      list=yes
      shift
      continue
      ;;
    --model)
      [[ -n ${2-} ]] || usage
      models+=("$2")
      ;;
    *) usage ;;
  esac
  shift 2
done
cd -- "$(dirname -- "$0")/.."
if [[ -z $limit ]]; then
  limit=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 8)
  [[ $limit =~ ^[1-9][0-9]{0,8}$ ]] || limit=8
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-effect.XXXXXXXX")
trap 'wait; rm -rf -- "$work"' EXIT
if [[ -z $compiler ]]; then
  compiler=$work/dx.wasm
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$compiler"
fi
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=33554432)
if [[ $OSTYPE == darwin* ]]; then run+=(-C native-unwind-info=n); fi
build=("${run[@]}" --dir verify::. --dir std::std "$compiler" --std-preopen)
"${build[@]}" --entry effect-select.dx build > "$work/select.wasm"
sources=compiler
if [[ $mutate == yes ]]; then
  sources=$work/snapshot
  mkdir "$sources"
  cp compiler/*.dx "$sources/"
fi
"${run[@]}" --dir "$work::out" --dir "$sources::." "$work/select.wasm" ${models[@]+"${models[@]}"} > "$work/models"
if [[ $list == yes ]]; then
  cat "$work/models"
  exit 0
fi
if [[ $mutate == yes ]]; then
  "${build[@]}" --entry effect-mutation.dx build > "$work/mutation.wasm"
  "${run[@]}" "$work/mutation.wasm" plan ${models[@]+"${models[@]}"} > "$work/edits"
  bash verify/effect-replay.sh prepare "$work" "$compiler"
fi
"${build[@]}" build < "$work/driver.dx" > "$work/driver.wasm"
"${run[@]}" --dir "$work::." --dir tests/fixtures::fixtures "$work/driver.wasm" setup
check() {
  local name=$1 count=$2 mode=$3 denied runs
  "${run[@]}" --dir "$work::." --dir tests/fixtures::fixtures "$work/driver.wasm" prepare "$name" > "$work/$name.requests"
  local session=("${run[@]}" --dir "$work::." --dir std::std "$compiler" --std-preopen --entry "$name.dx" session -- --batch "$name.dx")
  local verify=("${run[@]}" --dir "$work::." "$work/driver.wasm" check "$name")
  if [[ $mutate == yes && ( $mode == rows || $mode == collision ) ]]; then
    "${session[@]}" < "$work/$name.requests" > "$work/$name.replies"
    "${verify[@]}" < "$work/$name.replies" > "$work/$name.counts"
  else
    "${session[@]}" < "$work/$name.requests" | "${verify[@]}" > "$work/$name.counts"
  fi
  read -r denied runs < "$work/$name.counts"
  echo "Host effect model ($name) agreed on $((count - denied)) accepted and $denied rejected programs"
  if [[ $mode != check ]]; then
    bash verify/effect-replay.sh run "$work" "$work/$name.dx.jsonl" "$count" "$runs"
    echo "Matched results and host calls in $count Wasm modules over $runs executions ($name)"
  fi
}
programs=0
modules=0
executions=0
# Give each worker its own cursor so even older Bash versions can drain jobs safely.
worker() {
  local index=0 name count mode
  while read -r name count mode; do
    if (( index % limit == $1 )); then
      check "$name" "$count" "$mode" </dev/null > "$work/$name.log"
    fi
    index=$((index + 1))
  done < "$work/models"
}
size=0
while read -r name count mode; do
  programs=$((programs + count))
  if [[ $mode != check ]]; then
    if (( modules == 0 )) && [[ $mutate == no ]]; then bash verify/effect-replay.sh prepare-run "$work" "$compiler" </dev/null; fi
    modules=$((modules + count))
  fi
  size=$((size + 1))
done < "$work/models"
jobs=()
for ((i=0; i<size && i<limit; i++)); do
  worker "$i" &
  jobs+=("$!")
done
for pid in "${jobs[@]}"; do wait "$pid"; done
while read -r name count mode; do
  read -r denied runs < "$work/$name.counts"
  executions=$((executions + runs))
  cat "$work/$name.log"
done < "$work/models"
scope="across $size models"
if (( size == 1 )); then scope='against one model'; fi
echo "Verified $programs programs $scope with $executions executions of $modules Wasm modules"
if [[ $mutate == yes ]]; then
  bash verify/effect-mutation.sh "$work" "$limit" "$compiler"
fi
