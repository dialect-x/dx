(module
  (import "env" "heap" (memory $host 1 2))
  (memory $local 1 2)
  (data (memory $local) (i32.const 0) "A")
  (export "local" (memory $local)) (export "alias" (memory $local))
  (export "external" (memory $host))
  (func (export "read") (result i32) (i32.load8_u $local (i32.const 0))))
