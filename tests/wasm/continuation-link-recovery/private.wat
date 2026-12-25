(module
  (type $cell (struct (field i32)))
  (rec (type $work (func (param (ref null $k)) (result (ref $cell))))
    (type $k (cont $work)))
  (import "host" "receive" (func $receive (param (ref $k))))
  (export "run" (func $receive)))
