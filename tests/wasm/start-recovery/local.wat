(module
  (import "host" "record" (func $record (param i32)))
  (func $boot i32.const 7 call $record)
  (start $boot))
