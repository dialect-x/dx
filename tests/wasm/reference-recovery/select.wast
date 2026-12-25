(module
  (import "m" "input" (global $input (ref eq)))
  (import "m" "output" (global $output (ref eq)))
  (import "m" "record" (global $record (ref struct)))
  (import "m" "array" (global $array (ref array)))
  (import "channel" "channel" (func $channel (param i32) (result (ref eq))))
  (import "choose" "choose" (func $choose (result (ref eq))))
  (import "maybe" "maybe" (func $maybe (result eqref)))
  (func (export "channels") (result i32)
    i32.const 0 call $channel global.get $input ref.eq
    i32.const -1 call $channel global.get $output ref.eq i32.and)
  (func $classify (param eqref) (result i32)
    local.get 0 global.get $record ref.eq if i32.const 1 return end
    local.get 0 global.get $array ref.eq if i32.const 2 return end
    local.get 0 ref.is_null if i32.const 0 return end
    unreachable)
  (func (export "choose") (result i32) call $choose call $classify)
  (func (export "maybe") (result i32) call $maybe call $classify))
(assert_return (invoke "channels") (i32.const 1))
