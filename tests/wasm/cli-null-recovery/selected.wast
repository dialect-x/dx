(register "selected")
(module
  (import "host" "seed" (global $seed (ref extern)))
  (import "selected" "outside" (func $outside (result externref)))
  (func (export "same") (result i32)
    global.get $seed any.convert_extern ref.cast (ref eq)
    call $outside any.convert_extern ref.cast (ref eq)
    ref.eq))
(assert_return (invoke "same") (i32.const 1))
