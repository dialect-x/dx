(module
  (type $box (struct (field i32)))
  (import "m" "seed" (global $seed (ref struct)))
  (table $cells (export "cells") 4 5 eqref (global.get $seed))
  (global $n (ref i31) (ref.i31 (i32.const -7)))
  (elem (table $cells) (i32.const 1) (ref i31) (global.get $n))
  (elem (table $cells) (i32.const 2) structref (ref.null $box))
  (elem (table $cells) (i32.const 3) eqref (ref.i31 (i32.const 0))))
