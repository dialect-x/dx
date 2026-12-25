# Link each original module to the rebuilt version of its counterpart.
wasm-tools parse - -o "$work/exn-provider.wasm" <<'WAT'
(module
  (global (export "seed") nullexnref (ref.null noexn))
  (table (export "items") 1 nullexnref)
  (func (export "supply") (result nullexnref) ref.null noexn))
WAT
recover exn-provider exn-provider-rebuilt

wasm-tools parse - -o "$work/exn-consumer.wasm" <<'WAT'
(module
  (import "env" "supply" (func $supply (result nullexnref)))
  (import "env" "seed" (global $seed nullexnref))
  (import "env" "items" (table $items 1 nullexnref))
  (global $wide (export "wide") exnref (global.get $seed))
  (global $cell (export "cell") (mut nullexnref) (ref.null noexn))
  (table $slots (export "slots") 1 exnref)
  (func $id (export "id") (param nullexnref) (result nullexnref) local.get 0)
  (func (export "read") (result i32)
    call $supply call $id global.set $cell global.get $cell ref.is_null)
  (func (export "copy") (result i32)
    i32.const 0 i32.const 0 i32.const 1 table.copy $slots $items
    i32.const 0 table.get $slots ref.test (ref null noexn))
  (func (export "cast") (result i32) global.get $wide ref.cast (ref null noexn) ref.is_null)
  (func (export "raise") i32.const 0 table.get $items throw_ref))
WAT
recover exn-consumer exn-consumer-rebuilt

for consumer in exn-consumer exn-consumer-rebuilt; do
  provider=exn-provider
  if [[ $consumer == exn-consumer ]]; then provider=exn-provider-rebuilt; fi
  {
    binary_module "$provider"
    echo '(register "env")'
    binary_module "$consumer"
    cat <<'WAST'
(assert_return (invoke "read") (i32.const 1))
(assert_return (invoke "copy") (i32.const 1))
(assert_return (invoke "cast") (i32.const 1))
(assert_trap (invoke "raise") "null reference")
WAST
  } >>"$work/check.wast"
done
