(register "cells")
;; Reinterpret before crossing the host boundary so signaling NaNs keep their payload.
(module
  (import "cells" "g0" (global $g0 f32))
  (import "cells" "g1" (global $g1 (mut f64)))
  (import "cells" "g2" (global $g2 (mut f32)))
  (import "cells" "g3" (global $g3 f64))
  (import "cells" "g4" (global $g4 (mut f32)))
  (import "cells" "g5" (global $g5 (mut f64)))
  (import "cells" "g6" (global $g6 f32))
  (import "cells" "g7" (global $g7 (mut f64)))
  (func (export "bits") (result i32 i64 i32 i64 i32 i64 i32 i64)
    global.get $g0 i32.reinterpret_f32
    global.get $g1 i64.reinterpret_f64
    global.get $g2 i32.reinterpret_f32
    global.get $g3 i64.reinterpret_f64
    global.get $g4 i32.reinterpret_f32
    global.get $g5 i64.reinterpret_f64
    global.get $g6 i32.reinterpret_f32
    global.get $g7 i64.reinterpret_f64)
  (func (export "clear") (result i64 i32 i32 i64 i64)
    f64.const 0 global.set $g1 global.get $g1 i64.reinterpret_f64
    f32.const 0 global.set $g2 global.get $g2 i32.reinterpret_f32
    f32.const 0 global.set $g4 global.get $g4 i32.reinterpret_f32
    f64.const 0 global.set $g5 global.get $g5 i64.reinterpret_f64
    f64.const 0 global.set $g7 global.get $g7 i64.reinterpret_f64))
(assert_return (invoke "bits")
  (i32.const 0x80000000) (i64.const 0x8000000000000000)
  (i32.const 0xff812345) (i64.const 0x7ffabcde12345678)
  (i32.const 1) (i64.const 0x8000000000000001)
  (i32.const 0x7f7fffff) (i64.const 0x7ff0000000000000))
(assert_return (invoke "clear") (i64.const 0) (i32.const 0) (i32.const 0) (i64.const 0) (i64.const 0))
(assert_unlinkable (module (import "cells" "g0" (global (mut f32)))) "incompatible import type")
(assert_unlinkable (module (import "cells" "g3" (global (mut f64)))) "incompatible import type")
(assert_unlinkable (module (import "cells" "g6" (global (mut f32)))) "incompatible import type")
