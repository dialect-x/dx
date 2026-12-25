wasm-tools parse - -o "$work/elements.wasm" <<'WAT'
(module
  (import "env" "callbacks" (table 0 funcref))
  (func $one (result i32) i32.const 1)
  (func $two (result i32) i32.const 2)
  (elem (i32.const 0) $one $two)
  (elem (i32.const 1) $one))
WAT
recover_module elements elements-rebuilt
check_exports elements
for module in elements elements-rebuilt; do
  inspect "$module" --elements
  {
    echo '(module (table (export "callbacks") 2 funcref)) (register "env")'
    binary_module "$module"
    cat <<'WAST'
(module
  (type $f (func (result i32)))
  (import "env" "callbacks" (table 2 funcref))
  (func (export "call") (param i32) (result i32) local.get 0 call_indirect (type $f)))
(assert_return (invoke "call" (i32.const 0)) (i32.const 1))
(assert_return (invoke "call" (i32.const 1)) (i32.const 1))
(module (table (export "callbacks") 1 funcref))
(register "env")
(assert_trap
WAST
    binary_module "$module"
    echo '"out of bounds table access")'
  } >>"$work/check.wast"
done

echo '(module (func (export "") (result i32) i32.const 19))' | wasm-tools parse - -o "$work/unnamed.wasm"
recover_module unnamed unnamed-rebuilt
check_exports unnamed ''
for module in unnamed unnamed-rebuilt; do
  {
    binary_module "$module"
    echo '(assert_return (invoke "") (i32.const 19))'
  } >>"$work/check.wast"
done
