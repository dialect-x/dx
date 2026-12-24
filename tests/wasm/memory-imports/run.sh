cp tests/wasm/memory-imports/{main,storage,outside,check}.dx "$work/"
if [[ $group == "$suite" ]]; then
  printf '%s\n' '(module/exports explicit)' '(export "main" main)' >>"$work/main.dx"
fi
compile_provider main storage.dx
compile_provider outside
compile_fixture check.dx >"$work/check.wasm"

{
  # An otherwise compatible host still needs the unused memory import.
  # Check it before the linker has a registered spare from another host.
  echo '(module (memory (export "共有") 1 2) (global (export "base") i32 (i32.const 18)))'
  echo '(register "host") (assert_unlinkable'
  binary_module main
  echo '"unknown import")'

  for limits in '0 3' '1 4' '1'; do
    printf '(module (memory (export "共有") %s) (memory (export "spare") 0)\n' "$limits"
    echo '  (global (export "base") i32 (i32.const 18)))'
    echo '(register "host") (assert_unlinkable'
    binary_module main
    echo '"incompatible import type")'
  done

  cat tests/wasm/memory-imports/host.wast
  binary_module main '$memory'
  echo '(register "memory" $memory)'
  binary_module check
  echo '(assert_return (get $memory "observed") (i32.const 45))'
  echo '(assert_return (invoke "initialized") (i32.const 1))'
  echo '(assert_return (invoke $memory "grow") (i32.const 1))'
  if [[ $group == "$suite" ]]; then
    echo '(assert_return (invoke $memory "main") (i32.const 0))'
  else
    echo '(assert_return (invoke $memory "_start"))'
  fi
  echo '(assert_return (invoke "copied") (i32.const 7))'
  echo '(assert_return (invoke $memory "grow") (i32.const -1))'
  echo '(assert_return (invoke "shared") (i32.const 1))'
  echo '(assert_trap'
  binary_module outside
  echo '"out of bounds memory access")'
} >"$work/memory.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/memory.wast"
