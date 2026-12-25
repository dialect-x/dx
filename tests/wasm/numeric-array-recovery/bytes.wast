(register "bytes")
(module
  (import "bytes" "both" (func $both (param i32) (result i32 i32)))
  (func (export "range") (local $i i32)
    i32.const -256 local.set $i
    loop $next
      local.get $i call $both
      local.get $i i32.const 255 i32.and i32.ne if unreachable end
      local.get $i i32.extend8_s i32.ne if unreachable end
      local.get $i i32.const 1 i32.add local.tee $i i32.const 512 i32.lt_s br_if $next
    end))
(assert_return (invoke "range"))
(assert_return (get $calls "count") (i32.const 0))
(assert_return (invoke $bytes "fixed" (i32.const 0)) (i32.const 255))
(assert_return (get $calls "count") (i32.const 3))
(assert_return (invoke $bytes "fixed" (i32.const 1)) (i32.const 128))
(assert_return (get $calls "count") (i32.const 6))
(assert_return (invoke $bytes "fixed" (i32.const 2)) (i32.const 0))
(assert_return (get $calls "count") (i32.const 9))
(assert_return (invoke $bytes "edit" (i32.const 0)) (i32.const 1))
(assert_return (invoke $bytes "edit" (i32.const 1)) (i32.const 1))
(assert_return (invoke $bytes "edit" (i32.const 2)) (i32.const 254))
(assert_return (invoke $bytes "edit" (i32.const 3)) (i32.const 254))
(assert_return (invoke $bytes "readBefore") (i32.const -1))
(assert_return (invoke $bytes "data" (i32.const 0)) (i32.const 120))
(assert_return (invoke $bytes "data" (i32.const 1)) (i32.const 68))
(assert_return (invoke $bytes "length") (i32.const 0))
(assert_return (invoke $bytes "word") (i32.const 511))
(assert_return (invoke $bytes "different") (i32.const 0))
(assert_return (invoke $bytes "same") (i32.const 1))
(assert_trap (invoke $bytes "missing") "null reference")
(assert_trap (invoke $bytes "bad") "out of bounds array access")
(assert_return (get $calls "count") (i32.const 9))
