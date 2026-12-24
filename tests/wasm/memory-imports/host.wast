(module
  (memory (export "共有") 1 2)
  (memory (export "spare") 0)
  (global (export "base") i32 (i32.const 18))
  (func $fill (memory.fill (i32.const 0) (i32.const 99) (i32.const 65536)))
  (start $fill))
(register "host")
