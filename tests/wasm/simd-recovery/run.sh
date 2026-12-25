source "$work/recovery.sh"
build_checker arithmetic.dx opcode.dx predicate.dx

"${engine[@]}" "$work/check.wasm" | wasm-tools parse - -o "$work/lanes.wasm"
pending=()
source "$fixtures/values.sh"
source "$fixtures/bad-operands.sh"
source "$fixtures/memory.sh"
prepare_memory
prepare lanes rebuilt
compile_recovered "${pending[@]}"
check_memory
{
  check_values
  binary_module lanes
  echo '(register "original")'
  binary_module rebuilt
  echo '(register "rebuilt")'
  "${engine[@]}" --dir "$work::." "$work/check.wasm" rebuilt.dx
} >"$work/check.wast"
wasmtime wast -W simd=y,relaxed-simd=y "$work/check.wast"
