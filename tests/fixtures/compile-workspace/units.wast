(module
  (type $text (array (mut i16)))
  (import "expression" "value" (func $value (result (ref $text))))
  (import "replayed" "label" (func $label (result (ref $text))))
  (func $check (param $s (ref $text)) (result i32 i32 i32 i32 i32 i32)
    local.get $s array.len
    local.get $s i32.const 0 array.get_u $text
    local.get $s i32.const 1 array.get_u $text
    local.get $s i32.const 2 array.get_u $text
    local.get $s i32.const 3 array.get_u $text
    local.get $s i32.const 4 array.get_u $text)
  (func (export "before") (result i32 i32 i32 i32 i32 i32) call $value call $check)
  (func (export "after") (result i32 i32 i32 i32 i32 i32) call $label call $check))
(assert_return (invoke "before")
  (i32.const 5) (i32.const 0) (i32.const 55296) (i32.const 33) (i32.const 56320) (i32.const 65535))
(assert_return (invoke "after")
  (i32.const 5) (i32.const 0) (i32.const 55296) (i32.const 33) (i32.const 56320) (i32.const 65535))
