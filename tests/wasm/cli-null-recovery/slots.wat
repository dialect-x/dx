(module
  (import "host" "seed" (global $seed (ref extern)))
  (table (export "slots") 2 3 externref (global.get $seed))
  (global $empty externref (ref.null extern))
  (elem (i32.const 1) externref (global.get $empty)))
