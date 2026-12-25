(module
  (rec (type $f (func (param (ref null $k))))
    (type $k (cont $f)) (type (func)))
  (import "host" "receive" (func $receive (param (ref $k))))
  (global $answer (mut i32) i32.const 0)
  (func $work (type $f) i32.const 42 global.set $answer)
  (elem declare func $work)
  (func (export "run") (result i32)
    ref.func $work cont.new $k call $receive global.get $answer))
