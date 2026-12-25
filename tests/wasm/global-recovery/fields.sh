echo '(module (global (export "only") i32 (i32.const -7)))' | wasm-tools parse - -o "$work/only.wasm"
recover_module only only-rebuilt only
check_exports only only
for module in only only-rebuilt; do
  {
    binary_module "$module"
    echo '(register "subject")'
    echo '(assert_return (get "only") (i32.const -7))'
    echo '(assert_unlinkable (module (import "subject" "only" (global (mut i32)))) "incompatible import type")'
  } >>"$work/check.wast"
done

echo '(module (memory (export "heap") 1 2 shared))' | wasm-tools parse - -o "$work/heap.wasm"
recover_module heap heap-rebuilt heap
check_exports heap heap
for module in heap heap-rebuilt; do
  {
    binary_module "$module"
    cat <<'WAST'
(register "subject")
(module
  (import "subject" "heap" (memory 1 2 shared))
  (func (export "grow") (result i32) i32.const 1 memory.grow))
(assert_return (invoke "grow") (i32.const 1))
(assert_return (invoke "grow") (i32.const -1))
WAST
  } >>"$work/check.wast"
done

wasm-tools parse - -o "$work/fields.wasm" <<'WAT'
(module
  (func (export "add") (param i32 i32) (result i32) local.get 0 local.get 1 i32.add)
  (func (export "mul") (param i32 i32) (result i32) local.get 0 local.get 1 i32.mul)
  (global $counter (export "counter") (mut i32) (i32.const 42)) (memory (export "mem") 1 1))
WAT
recover_module fields fields-rebuilt
check_exports fields add mul counter mem
grep -Fq '(global (mut counter) i32/T 42)' "$work/fields-rebuilt.dx"
for module in fields fields-rebuilt; do
  {
    binary_module "$module" '$fields'
    cat <<'WAST'
(register "subject")
(assert_return (invoke "add" (i32.const 19) (i32.const 23)) (i32.const 42))
(assert_return (invoke "mul" (i32.const 6) (i32.const 7)) (i32.const 42))
(assert_return (get "counter") (i32.const 42))
(module
  (import "subject" "counter" (global $counter (mut i32)))
  (import "subject" "mem" (memory 1 1))
  (func (export "set") i32.const 3 global.set $counter)
  (func (export "size") (result i32) memory.size)
  (func (export "grow") (result i32) i32.const 1 memory.grow))
(assert_return (invoke "set"))
(assert_return (get $fields "counter") (i32.const 3))
(assert_return (invoke "size") (i32.const 1))
(assert_return (invoke "grow") (i32.const -1))
WAST
  } >>"$work/check.wast"
done

echo '(module)' | wasm-tools parse - -o "$work/empty.wasm"
recover_module empty empty-rebuilt
check_exports empty
binary_module empty >>"$work/check.wast"
binary_module empty-rebuilt >>"$work/check.wast"
