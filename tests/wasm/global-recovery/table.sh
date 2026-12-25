wasm-tools parse "$fixtures/table.wat" -o "$work/table.wasm"
names=(local apply alias host host-call empty)
recover_module table table-rebuilt "${names[@]}"
inspect table-rebuilt "${names[@]}"
for fragment in '(import/table host ' '(table local ' '(elements local ' \
    '(table/call host ' '(table/call local ' '(export "alias" (table local))' '(table t2 '; do
  grep -Fq "$fragment" "$work/table-rebuilt.dx"
done
recover_module table table-only-rebuilt local
inspect table-only-rebuilt local
for module in table table-rebuilt; do
  {
    echo '(module (table (export "callbacks") 1 2 funcref)) (register "env")'
    binary_module "$module" '$subject'
    echo '(register "subject")'
    cat "$fixtures/table.wast"
  } >>"$work/check.wast"
done

# Reinstantiate the original alongside the selection with a fresh host table.
for module in table table-only-rebuilt; do
  {
    echo '(module (table (export "callbacks") 1 2 funcref)) (register "env")'
    binary_module "$module"
    echo '(register "subject")'
    cat <<'WAST'
(module
  (type $unary (func (param i32) (result i32)))
  (import "subject" "local" (table 2 3 funcref))
  (func (export "increment") (result i32)
    i32.const 41 i32.const 0 call_indirect (type $unary)))
(assert_return (invoke "increment") (i32.const 42))
WAST
  } >>"$work/check.wast"
done

wasm-tools parse - -o "$work/slot.wasm" <<'WAT'
(module
  (import "env" "slot" (global $slot (mut funcref)))
  (export "left" (global $slot)) (export "right" (global $slot))
  (func (export "clear") ref.null func global.set $slot)
  (func (export "unused") unreachable))
WAT
recover_module slot slot-rebuilt right left clear
inspect slot-rebuilt right left clear
for module in slot slot-rebuilt; do
  {
    echo '(module (global (export "slot") (mut funcref) (ref.null func))) (register "env")'
    binary_module "$module" '$subject'
    cat "$fixtures/slot.wast"
  } >>"$work/check.wast"
done
