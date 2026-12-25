(module
  (import "env" "seed" (global funcref))
  (table (export "slots") 1 funcref (global.get 0)))
