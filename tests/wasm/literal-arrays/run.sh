compile_literal() {
  local -a imports=()
  if [[ $group == literal-array-command ]]; then
    "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry "$1.dx" build
  else
    if [[ $1 == large-dynamic ]]; then imports=(std/*.dx); fi
    compile_fixture "$1.dx" "${imports[@]}"
  fi
} >"$work/$1.wasm"

build_driver literal-arrays/check
"${engine[@]}" --dir "$work::." "$work/check.wasm" "$group" >"$work/plan"
if [[ $group == literal-array-command ]]; then
  # Compare stripped commands because module builds retain public functions and declared imports.
  inputs=() outputs=()
  while read -r name reference; do
    inputs+=("$name.dx")
    outputs+=("$name.wasm")
  done <"$work/plan"
  "${engine[@]}" --dir tools::. --dir std::std "$selected" --std-preopen --entry unpack-builds.dx build >"$work/unpack.wasm"
  "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry "${inputs[0]}" build -- --batch "${inputs[@]:1}" |
    "${engine[@]}" --dir "$work::." "$work/unpack.wasm" "${outputs[@]}"
  while read -r name reference; do
    if [[ $reference != - ]]; then cmp "$work/$reference.wasm" "$work/$name.wasm"; fi
  done <"$work/plan"
  printf 'build\n' | ./dx build --compiler "$selected" --stdio "$work/empty.dx" -o "$work/resident.wasm" |
    grep -Fx '{"ok":true}' >/dev/null
  cmp "$work/empty.wasm" "$work/resident.wasm"
fi

for name in typed erased packed-array string; do
  compile_literal "$name"
  # Compile the explicit dX unit result with the current compiler on either path.
  if [[ $kind == --adapter ]]; then
    compile_fixture --command "$name-client.dx" >"$work/$name-client.wasm"
  else
    "${engine[@]}" --dir "$work::." "$selected" --entry "$name-client.dx" build >"$work/$name-client.wasm"
  fi
  "${engine[@]}" --preload "provider=$work/$name.wasm" "$work/$name-client.wasm"
done

build_trace
source tests/wasm/literal-arrays/reads.sh
source tests/wasm/literal-arrays/large.sh
