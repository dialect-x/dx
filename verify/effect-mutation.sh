#!/usr/bin/env bash
# Builds each distinct edit in a private directory and replays all bound witnesses together.
set -euCo pipefail
work=$1
limit=$2
compiler=$3
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y)
driver=("${run[@]}" --dir "$work::." "$work/mutation.wasm")
mutant() {
  local kind=$1 leader=$2 name
  local dir="$work/$kind-$leader"
  shift
  mkdir "$dir"
  cp "$work/snapshot"/*.dx "$dir/"
  "${run[@]}" --dir "$dir::." "$work/mutation.wasm" patch "$kind" "$leader"
  "${run[@]}" -O gc-heap-initial-size=268435456 --dir "$dir::." --dir std::std "$compiler" \
    --std-preopen --entry lookup.dx build </dev/null > "$dir/compiler.wasm"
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
      mutant "${names[@]}" </dev/null
    fi
    index=$((index + 1))
  done < "$work/edits"
}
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
done < "$work/models"
while read -r name count mode; do cat "$work/$name.bound"; done < "$work/models"
