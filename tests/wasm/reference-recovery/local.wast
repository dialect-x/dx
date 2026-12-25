(module
  (type $s (struct))
  (type $a (array i32))
  (import "choose" "choose" (func $choose (param eqref i32) (result eqref)))
  (import "pick" "pick" (func $pick (param eqref i32) (result eqref)))
  (import "tee" "tee" (func $tee (param eqref) (result eqref)))
  (func (export "check") (param $flag i32) (result i32)
    (local $value eqref) (local $expected eqref)
    struct.new $s local.set $value
    local.get $flag if local.get $value local.set $expected end
    local.get $value local.get $flag call $choose local.get $expected ref.eq
    local.get $value local.get $flag call $pick local.get $expected ref.eq i32.and
    local.get $value call $tee local.get $value ref.eq i32.and
    ref.null none call $tee ref.is_null i32.and
    ref.null none local.get $flag call $choose ref.is_null i32.and
    ref.null none local.get $flag call $pick ref.is_null i32.and))
(assert_return (invoke "check" (i32.const 0)) (i32.const 1))
(assert_return (invoke "check" (i32.const 1)) (i32.const 1))
(assert_return (invoke "check" (i32.const -1)) (i32.const 1))
