#!/usr/bin/env bash
# Builds each distinct edit in a private directory and replays all bound witnesses together.
set -euCo pipefail
work=$1
limit=$2
compiler=$3
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y)
if [[ $OSTYPE == darwin* ]]; then run+=(-C native-unwind-info=n); fi
driver=("${run[@]}" --dir "$work::." "$work/mutation.wasm")
# Keep one binary per edit slot across runs, including focused selections.
cache=${DX_CACHE_DIR:-_build}/effect-v1
standard=std
if command -v sha256sum >/dev/null && mkdir -p -- "$cache" 2>/dev/null && [[ -w $cache ]]; then
  standard=$work/standard
  mkdir "$standard"
  cp std/*.dx "$standard/"
  cp "$compiler" "$work/seed.wasm"
  compiler=$work/seed.wasm
  common=$(cd "$work" && sha256sum seed.wasm standard/*.dx | sha256sum)
else
  cache=
fi
# Check the private copy so a concurrent replacement can at worst cause a miss.
restore() {
  local path=$1 dir=$2 key=$3 input output actual
  [[ -f $path.inputs && -f $path.wasm ]] || return 1
  read -r input output < "$path.inputs" || return 1
  [[ $input == "$key" ]] || return 1
  cp "$path.wasm" "$dir/compiler.wasm" || return 1
  actual=$(sha256sum < "$dir/compiler.wasm") || return 1
  [[ ${actual%% *} == "$output" ]] || false
}
publish() (
  local path=$1 dir=$2 key=$3 stage digest
  digest=$(sha256sum < "$dir/compiler.wasm") || return 1
  stage=$(mktemp -d "$cache/.build-XXXXXXXX") || return 1
  trap 'rm -r "$stage"' EXIT
  cp "$dir/compiler.wasm" "$stage/compiler" &&
    echo "$key ${digest%% *}" > "$stage/inputs" &&
    mv -f "$stage/compiler" "$path.wasm" &&
    mv -f "$stage/inputs" "$path.inputs"
)
build_mutant() {
  local kind=$1 leader=$2 dir=$3 path key
  mkdir "$dir"
  cp "$work/snapshot"/*.dx "$dir/"
  "${run[@]}" --dir "$dir::." "$work/mutation.wasm" patch "$kind" "$leader"
  if [[ -n $cache ]]; then
    path=$cache/${dir##*/}
    key=$(cd "$dir" && { echo "$common"; sha256sum ./*.dx; } | sha256sum)
    key=${key%% *}
    if restore "$path" "$dir" "$key"; then return; fi
    rm -f "$dir/compiler.wasm"
  fi
  # Each edit builds the complete compiler, so use the same heap as tools/bootstrap.sh.
  "${run[@]}" -O gc-heap-initial-size=536870912 --dir "$dir::." --dir "$standard::std" "$compiler" \
    --std-preopen --entry lookup.dx build </dev/null > "$dir/compiler.wasm"
  if [[ -n $cache ]]; then publish "$path" "$dir" "$key" || echo "Cannot cache $path" >&2; fi
}
# Compare every raw inspection and module before replaying the second compiler's results.
compare_model() {
  local kind=$1 name=$2 count=$3 denied runs replies
  "${run[@]}" -O gc-heap-initial-size=33554432 --dir "$work::." --dir std::std "$work/$kind/compiler.wasm" \
    --std-preopen --entry "$name.dx" session -- --batch "$name.dx" < "$work/$name.requests" > "$work/$name.$kind"
  cmp "$work/$name.replies" "$work/$name.$kind" >&2
  if [[ $kind == collision ]]; then
    sed -n '1p' "$work/$name.log"
  else
    "${run[@]}" --dir "$work::." "$work/driver.wasm" rows "$name" < "$work/$name.$kind" > "$work/$name.row-counts"
    read -r denied runs replies < "$work/$name.row-counts"
    bash verify/effect-replay.sh run "$work" "$work/$name.dx.jsonl" "$count" "$runs"
    cat "$work/$name.log"
    echo "Matched $replies checker replies and $count Wasm modules with row substitution disabled"
  fi
}
mutant() {
  local kind=$1 leader=$2 name
  local dir="$work/$kind-$leader"
  shift
  build_mutant "$kind" "$leader" "$dir"
  mkfifo "$dir/replies"
  for name in "$@"; do
    # Keep short-lived compiler builds from starting nested compilation pools.
    local session=("${run[@]}" -C parallel-compilation=n -O opt-level=0,regalloc-algorithm=single-pass
      --dir "$work::." --dir std::std "$dir/compiler.wasm"
      --std-preopen --entry "$name.dx" session -- --batch "$name.dx")
    # The verifier closes the request pipe as soon as a witness has been found.
    "${driver[@]}" probe "$kind" "$name" < "$dir/replies" | "${session[@]}" > "$dir/replies"
    if [[ $kind == bound ]]; then
      "${session[@]}" < "$work/$name.emit" | "${driver[@]}" emitted "$name"
    fi
  done
  rm -r -- "$dir"
}
worker() {
  local index=0 names
  while read -r -a names; do
    if (( index % limit == $1 )); then
      case ${names[0]} in
        rows|collision) compare_model "${names[@]}" </dev/null > "$work/${names[1]}.comparison" ;;
        *) mutant "${names[@]}" </dev/null ;;
      esac
    fi
    index=$((index + 1))
  done < "$work/edits"
}
# All models of each comparison kind use the same modified compiler.
while read -r kind leader rest; do
  case $kind in
    rows|collision)
      if [[ ! -d $work/$kind ]]; then build_mutant "$kind" "$leader" "$work/$kind"; fi
      ;;
  esac
done < "$work/edits"
jobs=()
trap 'wait' EXIT
while read -r line; do
  worker "${#jobs[@]}" &
  jobs+=("$!")
  if (( ${#jobs[@]} >= limit )); then break; fi
done < "$work/edits"
for pid in "${jobs[@]}"; do wait "$pid"; done

size=0
while read -r name count mode; do
  cat "$work/$name.witness"
  echo
  size=$((size + 1))
done < "$work/models" > "$work/witnesses.jsonl"
bash verify/effect-replay.sh witness "$work" "$work/witnesses.jsonl" "$size"
while read -r name count mode; do
  if [[ -f $work/$name.report ]]; then cat "$work/$name.report"; fi
  if [[ -f $work/$name.cache ]]; then cat "$work/$name.cache"; fi
  if [[ $mode == rows || $mode == collision ]]; then cat "$work/$name.comparison"; fi
done < "$work/models"
while read -r name count mode; do cat "$work/$name.bound"; done < "$work/models"
