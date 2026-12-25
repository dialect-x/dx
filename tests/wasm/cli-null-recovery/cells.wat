(module
  (import "host" "seed" (global $seed i32))
  (table (export "cells") 3 i31ref (ref.i31 (i32.mul (global.get $seed) (i32.const 2))))
  (global $packed (ref i31) (ref.i31 (i32.const 0)))
  (elem (i32.const 1) i31ref (global.get $packed) (ref.null none)))
