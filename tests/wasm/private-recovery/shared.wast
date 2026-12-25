(register "original" $shared)
(register "rebuilt" $shared-all)
(module
  (type $bytes (array (mut i8)))
  (type $echo (func (param (ref null $bytes)) (result (ref null $bytes))))
  (import "input" "value" (func $value (result (ref $bytes))))
  (import "original" "echo" (func $original (type $echo)))
  (import "rebuilt" "echo" (func $rebuilt (type $echo)))
  (func (export "same") (result i32) (local $input (ref $bytes))
    call $value local.tee $input call $original local.get $input ref.eq
    local.get $input call $rebuilt local.get $input ref.eq i32.and
    ref.null $bytes call $original ref.is_null i32.and
    ref.null $bytes call $rebuilt ref.is_null i32.and))
(assert_return (invoke "same") (i32.const 1))
