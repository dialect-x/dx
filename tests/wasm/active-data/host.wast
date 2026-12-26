(module $host
  (memory (export "bytes") 1)
  (func $fill (memory.fill (i32.const 0) (i32.const 99) (i32.const 65536)))
  (start $fill))
(register "host" $host)
