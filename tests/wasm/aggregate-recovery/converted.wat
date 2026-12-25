(module
  (type $box (struct (field anyref)))
  (import "env" "object" (global $object externref))
  (table $t 1 (ref $box) (struct.new $box (any.convert_extern (global.get $object))))
  (func (export "run") (result externref)
    i32.const 0 table.get $t struct.get $box 0 extern.convert_any))
