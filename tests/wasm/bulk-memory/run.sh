build_driver bulk-memory/generate
"${engine[@]}" "$work/generate.wasm" >"$work/seed.dx"
cat "$work/memory-operation.dx" tests/wasm/bulk-memory/client.dx >"$work/client.dx"
cp tests/wasm/bulk-memory/{discard,check}.dx "$work/"

build_bulk() {
  local name=$1 symbol
  shift
  if [[ $group == bulk-command ]]; then
    echo '(fn main [] unit/T ())' >>"$work/$name.dx"
    for symbol in "$@"; do printf '(export "%s" %s)\n' "$symbol" "$symbol"; done >>"$work/$name.dx"
    "${engine[@]}" --dir "$work::." "$selected" --entry "$name.dx" build >"$work/$name.wasm"
  else
    compile_fixture "$name.dx" >"$work/$name.wasm"
  fi
}
build_bulk seed copy drop-seed quit label
build_bulk client copy fill read events ordered stop-first stop-middle stop-last failing
build_bulk discard discard
compile_fixture check.dx std/*.dx >"$work/check.wasm"
{
  echo '(module (memory (export "bytes") 1))'
  echo '(register "env")'
  binary_module seed 'definition $source'
  echo '(module instance $seed $source)'
  binary_module client '$client'
  echo '(register "client")'
  binary_module check
  cat tests/wasm/bulk-memory/check.wast
  # Reinstantiate the exact bytes with a fresh memory after dropping the first instance's segment.
  echo '(module $fresh (memory (export "bytes") 1)
    (func (export "byte") (result i32) (i32.load8_u (i32.const 10))))'
  echo '(register "env")'
  echo '(module instance $other $source)'
  echo '(assert_return (invoke $other "copy" (i32.const 10) (i32.const 3) (i32.const 1)) (i32.const 0))'
  echo '(assert_return (invoke $fresh "byte") (i32.const 40))'
  binary_module discard
  echo '(assert_return (invoke "discard") (i32.const 0))'
} >"$work/bulk.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/bulk.wast"
